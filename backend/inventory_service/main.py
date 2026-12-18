"""
Inventory Service — FastAPI
THE HARD PART: Two-phase reservation (PRD §7)
Phase 1: Atomic Redis Lua check-and-decrement (no race window)
Phase 2: Postgres optimistic locking commit (version = X)
Routes: POST /inventory/{event_id}/hold, DELETE /inventory/{event_id}/hold
"""
import os
import sys
import uuid
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from fastapi import FastAPI, HTTPException, Depends, Header
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from prometheus_client import make_asgi_app

from shared.database import get_db
from shared.models import Event, Inventory, Order, User
from shared.auth import (
    get_current_buyer,
    verify_admission_token,
    verify_internal_secret,
    get_cors_origins,
)
from shared.redis_client import (
    attempt_hold,
    release_hold,
    get_inventory_count,
    is_user_active,
    remove_active_user,
    get_redis,
)
from shared.metrics import (
    hold_granted_total,
    hold_rejected_total,
    oversell_count,
)
from shared.utils import parse_uuid, mark_hold_activity

app = FastAPI(title="FlashGate Inventory Service", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

metrics_app = make_asgi_app()
app.mount("/metrics", metrics_app)

HOLD_TTL_SECONDS = 600  # 10 minutes
_optional_bearer = HTTPBearer(auto_error=False)


class HoldRequest(BaseModel):
    admission_token: str | None = None  # short-lived JWT from admission service


class HoldResponse(BaseModel):
    order_id: str
    event_id: str
    status: str
    expires_at: str
    idempotency_key: str


async def _invalidate_event_cache(slug: str) -> None:
    try:
        r = await get_redis()
        await r.delete(f"event:cache:{slug}")
    except Exception:
        pass


async def get_hold_cancel_user(
    creds: HTTPAuthorizationCredentials | None = Depends(_optional_bearer),
    x_internal_secret: str | None = Header(default=None, alias="X-Internal-Secret"),
    x_user_id: str | None = Header(default=None, alias="X-User-Id"),
) -> str:
    """Allow buyer JWT OR internal service secret + X-User-Id header."""
    if x_internal_secret is not None:
        verify_internal_secret(x_internal_secret)
        if not x_user_id:
            raise HTTPException(status_code=400, detail="X-User-Id header required for internal call")
        return x_user_id
    if creds is not None:
        return get_current_buyer(creds)
    raise HTTPException(status_code=401, detail="Authentication required")


@app.post("/inventory/{event_id}/hold", response_model=HoldResponse)
async def create_hold(
    event_id: str,
    body: HoldRequest,
    user_id: str = Depends(get_current_buyer),
    db: AsyncSession = Depends(get_db),
):
    """
    Two-phase reservation:
    0. Enforce admission token scope + active checkout membership
    1. Atomic Redis Lua: check inventory > 0, decrement, set hold TTL
    2. Postgres optimistic lock: version-guarded UPDATE + PENDING order creation
    """
    event_uuid = parse_uuid(event_id, "event_id")
    user_uuid = parse_uuid(user_id, "user_id")
    canonical_event_id = str(event_uuid)

    verify_admission_token(body.admission_token or "", canonical_event_id, user_id)
    if not await is_user_active(canonical_event_id, user_id):
        raise HTTPException(status_code=403, detail="User is not admitted to checkout")

    event = await db.get(Event, event_uuid)
    if not event:
        raise HTTPException(status_code=404, detail="Event not found")
    if event.status != "live":
        raise HTTPException(status_code=409, detail=f"Event is not accepting orders: {event.status}")

    existing_order = await db.scalar(
        select(Order).where(
            Order.user_id == user_uuid,
            Order.event_id == event_uuid,
            Order.status == "PENDING",
        )
    )
    if existing_order:
        return HoldResponse(
            order_id=str(existing_order.id),
            event_id=canonical_event_id,
            status="PENDING",
            expires_at=existing_order.expires_at.isoformat(),
            idempotency_key=existing_order.idempotency_key,
        )

    # ─── Phase 1: Redis Lua atomic check-and-decrement ────────────────────────
    result = await attempt_hold(canonical_event_id, user_id, HOLD_TTL_SECONDS)

    if result == -2:
        existing_order = await db.scalar(
            select(Order).where(
                Order.user_id == user_uuid,
                Order.event_id == event_uuid,
                Order.status == "PENDING",
            )
        )
        if existing_order:
            return HoldResponse(
                order_id=str(existing_order.id),
                event_id=canonical_event_id,
                status="PENDING",
                expires_at=existing_order.expires_at.isoformat(),
                idempotency_key=existing_order.idempotency_key,
            )
        raise HTTPException(status_code=409, detail="Hold already active — please retry")

    if result == 0:
        hold_rejected_total.inc()
        raise HTTPException(status_code=409, detail="Sold out — no inventory available")
    if result == -1:
        raise HTTPException(status_code=503, detail="Inventory not initialized")

    hold_granted_total.inc()

    # ─── Phase 2: Postgres optimistic locking + order commit ──────────────────
    try:
        inventory = await db.get(Inventory, event_uuid)
        if not inventory:
            await release_hold(canonical_event_id, user_id)
            raise HTTPException(status_code=503, detail="Inventory record missing")

        current_version = inventory.version
        result_pg = await db.execute(
            update(Inventory)
            .where(
                Inventory.event_id == event_uuid,
                Inventory.version == current_version,
                Inventory.available_count > 0,
            )
            .values(
                available_count=Inventory.available_count - 1,
                version=current_version + 1,
            )
            .returning(Inventory.available_count)
        )
        new_count = result_pg.scalar()

        if new_count is None:
            await release_hold(canonical_event_id, user_id)
            hold_rejected_total.inc()
            raise HTTPException(status_code=409, detail="Concurrent update conflict — try again")

        if new_count < 0:
            await release_hold(canonical_event_id, user_id)
            oversell_count.inc()
            raise HTTPException(status_code=500, detail="OVERSELL DETECTED — this is a critical bug")

        idempotency_key = str(uuid.uuid4())
        expires_at = datetime.now(timezone.utc) + timedelta(seconds=HOLD_TTL_SECONDS)

        user = await db.get(User, user_uuid)
        if not user:
            user = User(id=user_uuid, email=f"{user_id}@flashgate.internal")
            db.add(user)
            await db.flush()

        order = Order(
            user_id=user_uuid,
            event_id=event_uuid,
            status="PENDING",
            idempotency_key=idempotency_key,
            expires_at=expires_at,
        )
        db.add(order)

        if new_count == 0:
            event.status = "sold_out"

        await db.flush()
        await db.commit()
    except HTTPException:
        await db.rollback()
        raise
    except Exception:
        await db.rollback()
        await release_hold(canonical_event_id, user_id)
        raise

    if new_count == 0:
        await _invalidate_event_cache(event.slug)

    mark_hold_activity(HOLD_TTL_SECONDS + 120)

    return HoldResponse(
        order_id=str(order.id),
        event_id=canonical_event_id,
        status="PENDING",
        expires_at=expires_at.isoformat(),
        idempotency_key=idempotency_key,
    )


async def execute_cancel_hold(event_id: str, user_id: str, db: AsyncSession) -> dict:
    """Cancel hold in Postgres + Redis and clear active slot (HTTP or in-process)."""
    event_uuid = parse_uuid(event_id, "event_id")
    user_uuid = parse_uuid(user_id, "user_id")
    canonical_event_id = str(event_uuid)

    order = await db.scalar(
        select(Order).where(
            Order.user_id == user_uuid,
            Order.event_id == event_uuid,
            Order.status == "PENDING",
        )
    )
    if not order:
        raise HTTPException(status_code=404, detail="No active hold found")

    res = await db.execute(
        update(Order)
        .where(Order.id == order.id, Order.status == "PENDING")
        .values(status="CANCELLED")
    )
    if res.rowcount != 1:
        raise HTTPException(status_code=409, detail="Hold no longer active")

    await release_hold(canonical_event_id, user_id)
    await remove_active_user(canonical_event_id, user_id)

    inventory = await db.get(Inventory, event_uuid)
    if inventory:
        new_inv = await db.execute(
            update(Inventory)
            .where(Inventory.event_id == event_uuid)
            .values(available_count=Inventory.available_count + 1)
            .returning(Inventory.available_count)
        )
        new_count = new_inv.scalar()
        if new_count and new_count > 0:
            event = await db.get(Event, event_uuid)
            if event and event.status == "sold_out":
                event.status = "live"
                await _invalidate_event_cache(event.slug)

    return {"status": "cancelled", "order_id": str(order.id)}


@app.delete("/inventory/{event_id}/hold")
async def cancel_hold(
    event_id: str,
    user_id: str = Depends(get_hold_cancel_user),
    db: AsyncSession = Depends(get_db),
):
    """Cancel hold, return inventory to Postgres + Redis, and clear active slot."""
    return await execute_cancel_hold(event_id, user_id, db)


@app.get("/inventory/{event_id}")
async def get_inventory(event_id: str, db: AsyncSession = Depends(get_db)):
    """Current inventory state — Redis + Postgres."""
    event_uuid = parse_uuid(event_id, "event_id")
    canonical_event_id = str(event_uuid)
    redis_count = await get_inventory_count(canonical_event_id)
    inventory = await db.get(Inventory, event_uuid)
    pg_count = inventory.available_count if inventory else None
    return {
        "event_id": canonical_event_id,
        "redis_count": redis_count,
        "postgres_count": pg_count,
        "in_sync": redis_count == pg_count,
    }


@app.get("/health")
async def health():
    return {"status": "ok", "service": "inventory"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8003, log_level="info")
