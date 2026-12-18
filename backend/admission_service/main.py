"""
Admission Service — FastAPI + WebSocket
Handles: Queue join, live position push over WebSocket, admitter loop
Routes: /queue/{event_id}/join, /queue/{event_id}/ws, /queue/{event_id}/status
"""
import os
import sys
import asyncio
from datetime import datetime, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException, Depends, Request
from fastapi.middleware.cors import CORSMiddleware
from prometheus_client import make_asgi_app

from shared.auth import (
    get_current_buyer,
    decode_token,
    create_admission_token,
    get_cors_origins,
)
from shared.redis_client import (
    queue_join,
    queue_position,
    queue_depth,
    queue_admit_front,
    is_user_active,
    active_count,
    check_rate_limit,
    get_queued_events,
    remove_queued_event,
    prune_expired_active,
)
from shared.metrics import (
    queue_depth as queue_depth_metric,
    ws_connections_active,
    admission_rate,
)

ADMISSION_CAPACITY = int(os.getenv("ADMISSION_CAPACITY", "200"))
ADMIT_INTERVAL_SECONDS = float(os.getenv("ADMIT_INTERVAL", "5"))
IDLE_ADMIT_INTERVAL_SECONDS = float(os.getenv("IDLE_ADMIT_INTERVAL", "30"))
POSITION_PUSH_INTERVAL = float(os.getenv("POSITION_PUSH_INTERVAL", "5"))
QUEUE_USER_RATE_LIMIT = int(os.getenv("QUEUE_USER_RATE_LIMIT", "10"))
QUEUE_IP_RATE_LIMIT = int(os.getenv("QUEUE_IP_RATE_LIMIT", "5000"))

app = FastAPI(title="FlashGate Admission Service", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

metrics_app = make_asgi_app()
app.mount("/metrics", metrics_app)

# WebSocket connection registry: event_id -> {user_id: websocket}
_ws_registry: dict[str, dict[str, WebSocket]] = {}
_queue_wake_event: asyncio.Event | None = None


def _get_queue_wake_event() -> asyncio.Event:
    global _queue_wake_event
    if _queue_wake_event is None:
        _queue_wake_event = asyncio.Event()
    return _queue_wake_event


def notify_queue_joined() -> None:
    """Wake an idle admitter_loop immediately when a buyer joins a queue."""
    if _queue_wake_event is not None:
        _queue_wake_event.set()


# ─── Queue Join ───────────────────────────────────────────────────────────────

@app.post("/queue/{event_id}/join")
async def join_queue(
    event_id: str,
    request: Request,
    user_id: str = Depends(get_current_buyer),
):
    user_limit = int(os.getenv("QUEUE_USER_RATE_LIMIT", str(QUEUE_USER_RATE_LIMIT)))
    ip_limit = int(os.getenv("QUEUE_IP_RATE_LIMIT", str(QUEUE_IP_RATE_LIMIT)))

    if not await check_rate_limit(f"rate_limit:join:user:{user_id}", user_limit, 60):
        raise HTTPException(status_code=429, detail="Too many queue join attempts for user")

    client_ip = request.headers.get("x-real-ip") or (
        request.client.host if request.client else "unknown"
    )
    if not await check_rate_limit(f"rate_limit:join:ip:{client_ip}", ip_limit, 60):
        raise HTTPException(status_code=429, detail="Too many queue join attempts")

    if await is_user_active(event_id, user_id):
        admission_token = create_admission_token(user_id, event_id)
        return {
            "status": "admitted",
            "position": 0,
            "message": "You are already admitted",
            "admission_token": admission_token,
            "event_id": event_id,
        }

    ts_ms = datetime.now(timezone.utc).timestamp() * 1000
    position = await queue_join(event_id, user_id, ts_ms)
    notify_queue_joined()
    q_size = await queue_depth(event_id)

    queue_depth_metric.labels(event_id=event_id).set(q_size)

    estimated_wait_minutes = max(
        1, round(position / max(ADMISSION_CAPACITY, 1) * ADMIT_INTERVAL_SECONDS / 60)
    )

    return {
        "status": "queued",
        "position": position,
        "queue_depth": q_size,
        "estimated_wait_minutes": estimated_wait_minutes,
        "event_id": event_id,
    }


@app.get("/queue/{event_id}/status")
async def queue_status(
    event_id: str,
    user_id: str = Depends(get_current_buyer),
):
    """Polling fallback if WebSocket unavailable."""
    if await is_user_active(event_id, user_id):
        admission_token = create_admission_token(user_id, event_id)
        return {
            "status": "admitted",
            "position": 0,
            "admission_token": admission_token,
            "event_id": event_id,
        }

    position = await queue_position(event_id, user_id)
    if position is None:
        return {"status": "not_queued", "position": None}

    return {
        "status": "queued",
        "position": position,
        "queue_depth": await queue_depth(event_id),
    }


# ─── WebSocket — Live Position Push ──────────────────────────────────────────

@app.websocket("/queue/{event_id}/ws")
async def websocket_queue(websocket: WebSocket, event_id: str, token: str):
    """
    WebSocket: pushes live queue position every POSITION_PUSH_INTERVAL seconds.
    On admission: sends {"type": "admitted", "token": <jwt>, "admission_token": <jwt>} then closes.
    """
    try:
        payload = decode_token(token)
        user_id = payload["sub"]
        if payload.get("role") != "buyer":
            await websocket.close(code=4003)
            return
    except Exception:
        await websocket.close(code=4001)
        return

    await websocket.accept()
    ws_connections_active.inc()

    if event_id not in _ws_registry:
        _ws_registry[event_id] = {}
    _ws_registry[event_id][user_id] = websocket

    try:
        while True:
            if await is_user_active(event_id, user_id):
                admission_token = create_admission_token(user_id, event_id)
                await websocket.send_json({
                    "type": "admitted",
                    "token": admission_token,
                    "admission_token": admission_token,
                    "event_id": event_id,
                })
                break

            pos = await queue_position(event_id, user_id)
            if pos is None:
                await websocket.send_json({"type": "not_in_queue"})
                break

            q_size = await queue_depth(event_id)
            estimated_minutes = max(
                1, round(pos / max(ADMISSION_CAPACITY, 1) * ADMIT_INTERVAL_SECONDS / 60)
            )
            await websocket.send_json({
                "type": "position",
                "position": pos,
                "queue_depth": q_size,
                "estimated_wait_minutes": estimated_minutes,
                "event_id": event_id,
            })
            await asyncio.sleep(POSITION_PUSH_INTERVAL)

    except WebSocketDisconnect:
        pass
    except Exception as e:
        print(f"WS error for {user_id}: {e}")
    finally:
        ws_connections_active.dec()
        if event_id in _ws_registry:
            _ws_registry[event_id].pop(user_id, None)


# ─── Admitter Loop — runs in background ──────────────────────────────────────

async def run_admitter_cycle() -> bool:
    """
    Execute one admission cycle across all queued events.
    Returns True if any queued event was processed, False if idle (zero Redis queue work).
    """
    capacity = int(os.getenv("ADMISSION_CAPACITY", str(ADMISSION_CAPACITY)))
    event_ids = await get_queued_events()
    if not event_ids:
        return False

    for event_id in event_ids:
        await prune_expired_active(event_id)

        q_before = await queue_depth(event_id)
        if q_before == 0:
            await remove_queued_event(event_id)
            queue_depth_metric.labels(event_id=event_id).set(0)
            continue

        current_active = await active_count(event_id)
        slots_available = max(0, capacity - current_active)

        if slots_available <= 0:
            queue_depth_metric.labels(event_id=event_id).set(q_before)
            continue

        admitted_users = await queue_admit_front(event_id, slots_available)
        if admitted_users:
            admission_rate.labels(event_id=event_id).inc(len(admitted_users))

            if event_id in _ws_registry:
                for user_id in admitted_users:
                    ws = _ws_registry[event_id].get(user_id)
                    if ws:
                        try:
                            admission_token = create_admission_token(user_id, event_id)
                            await ws.send_json({
                                "type": "admitted",
                                "token": admission_token,
                                "admission_token": admission_token,
                                "event_id": event_id,
                            })
                        except Exception:
                            pass

        q_size = await queue_depth(event_id)
        if q_size == 0:
            await remove_queued_event(event_id)
        queue_depth_metric.labels(event_id=event_id).set(q_size)

    return True


async def admitter_loop():
    """
    Background task: promote front N buyers from queued events into active slots.
    Backs off to IDLE_ADMIT_INTERVAL when no queues are active to conserve Redis commands,
    and wakes immediately when notify_queue_joined() is signaled.
    """
    print("Admitter loop started")
    wake_event = _get_queue_wake_event()
    while True:
        has_work = False
        try:
            has_work = bool(await run_admitter_cycle())
        except asyncio.CancelledError:
            raise
        except Exception as e:
            print(f"Admitter loop error: {e}")

        if has_work:
            await asyncio.sleep(ADMIT_INTERVAL_SECONDS)
            continue

        wake_event.clear()
        idle_wait = float(os.getenv("IDLE_ADMIT_INTERVAL", str(IDLE_ADMIT_INTERVAL_SECONDS)))
        try:
            await asyncio.wait_for(wake_event.wait(), timeout=idle_wait)
        except asyncio.TimeoutError:
            pass


@app.on_event("startup")
async def startup():
    asyncio.create_task(admitter_loop())


@app.get("/health")
async def health():
    return {"status": "ok", "service": "admission"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8002, log_level="info")
