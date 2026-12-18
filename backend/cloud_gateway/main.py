"""
Unified Single-Service Cloud Gateway — FastAPI
Combines public catalog, admission, inventory, and order routers into one
512MB-friendly process for zero-card Render deployment while keeping internal
payment execution strictly in-process (never exposing /payments/* publicly).
"""
import asyncio
from contextlib import asynccontextmanager
import os
import sys

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.routing import APIRoute, APIWebSocketRoute
from prometheus_client import make_asgi_app

from shared.auth import get_cors_origins
from shared.mq import (
    close as mq_close,
    get_rabbitmq_url,
    set_in_process_order_confirmed_handler,
    setup_topology,
)
from shared.redis_client import close_redis
from shared.database import AsyncSessionLocal
from shared.models import Order
from shared.utils import mark_hold_activity
from sqlalchemy import select

from admission_service.main import admitter_loop, app as admission_app
from catalog_service.main import app as catalog_app
from inventory_service.main import app as inventory_app
from notification_worker.worker import (
    consume_notifications,
    handle_order_confirmed_payload,
)
from order_service.main import app as order_app
from reaper_worker.worker import reconcile_redis_postgres, reaper_loop


async def _init_cloud_integrations(gateway_app: FastAPI) -> None:
    """Initialize RabbitMQ topology and Redis/Postgres parity without blocking /health."""
    tasks: list[asyncio.Task] = getattr(gateway_app.state, "bg_tasks", [])

    mq_url = get_rabbitmq_url()
    if mq_url:
        try:
            await asyncio.wait_for(setup_topology(), timeout=15.0)
        except Exception as exc:
            print(f"RabbitMQ setup failed ({exc}); using in-process fallback", flush=True)
        else:
            tasks.append(
                asyncio.create_task(consume_notifications(), name="notification_consumer")
            )

    try:
        await asyncio.wait_for(reconcile_redis_postgres(), timeout=15.0)
        async with AsyncSessionLocal() as db:
            pending_id = await asyncio.wait_for(
                db.scalar(select(Order.id).where(Order.status == "PENDING").limit(1)),
                timeout=10.0,
            )
            if pending_id is not None:
                mark_hold_activity(720)
    except Exception as exc:
        print(f"Startup reconciliation warning: {exc}", flush=True)


@asynccontextmanager
async def lifespan(gateway_app: FastAPI):
    """Manage background loops and optional RabbitMQ consumer in unified mode."""
    prev_unified = os.environ.get("UNIFIED_CLOUD_MODE")
    os.environ.setdefault("UNIFIED_CLOUD_MODE", "true")
    tasks: list[asyncio.Task] = []
    gateway_app.state.bg_tasks = tasks
    set_in_process_order_confirmed_handler(handle_order_confirmed_payload)

    tasks.append(asyncio.create_task(_init_cloud_integrations(gateway_app), name="cloud_init"))
    tasks.append(asyncio.create_task(admitter_loop(), name="admitter_loop"))
    tasks.append(asyncio.create_task(reaper_loop(), name="reaper_loop"))

    try:
        yield
    finally:
        for task in tasks:
            task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
        try:
            await mq_close()
        except Exception as exc:
            print(f"MQ close warning: {exc}")
        try:
            await close_redis()
        except Exception as exc:
            print(f"Redis close warning: {exc}")
        if prev_unified is None:
            os.environ.pop("UNIFIED_CLOUD_MODE", None)
        else:
            os.environ["UNIFIED_CLOUD_MODE"] = prev_unified


app = FastAPI(
    title="FlashGate Cloud Gateway",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

metrics_app = make_asgi_app()
app.mount("/metrics", metrics_app)


@app.get("/health")
async def health():
    return {"status": "ok", "mode": "cloud_unified"}


for _sub_app in (catalog_app, admission_app, inventory_app, order_app):
    for _route in _sub_app.routes:
        if _route.path in {"/health", "/metrics"}:
            continue
        if isinstance(_route, APIRoute):
            app.add_api_route(
                _route.path,
                _route.endpoint,
                methods=list(_route.methods or []),
                response_model=_route.response_model,
                status_code=_route.status_code,
                name=_route.name,
                summary=_route.summary,
                description=_route.description,
                tags=_route.tags,
                include_in_schema=_route.include_in_schema,
            )
        elif isinstance(_route, APIWebSocketRoute):
            app.add_api_websocket_route(
                _route.path,
                _route.endpoint,
                name=_route.name,
            )


if __name__ == "__main__":
    import uvicorn

    os.environ.setdefault("UNIFIED_CLOUD_MODE", "true")
    port = int(os.getenv("PORT", "8000"))
    uvicorn.run(app, host="0.0.0.0", port=port, log_level="info")
