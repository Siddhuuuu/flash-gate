"""
Order Service — FastAPI
Orchestrates: hold -> payment intent -> confirm -> notify pipeline
Routes: GET/POST /orders, GET /orders/{id}, POST /orders/{id}/payment-intent, POST /orders/{id}/pay, POST /orders/{id}/cancel
"""
import asyncio
import os
import sys
import time
import uuid
import httpx
import stripe
from datetime import datetime, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from fastapi import FastAPI, HTTPException, Depends
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, EmailStr
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from prometheus_client import make_asgi_app

from shared.database import get_db
from shared.models import Order, Event, User, Payment, Inventory
from shared.auth import (
    get_current_buyer,
    get_cors_origins,
    INTERNAL_SECRET,
    is_production,
)
from shared.mq import publish_order_confirmed, setup_topology
from shared.metrics import order_throughput, payment_latency_seconds
from shared.redis_client import (
    remove_active_user,
    release_hold,
    incr_inventory,
    clear_hold_marker,
    get_redis,
)
from shared.utils import parse_uuid, is_real_stripe_key

INVENTORY_SERVICE_URL = os.getenv("INVENTORY_SERVICE_URL", "http://inventory:8003")
PAYMENT_SERVICE_URL = os.getenv("PAYMENT_SERVICE_URL", "http://payment:8005")


def _is_unified_cloud_mode() -> bool:
    return os.getenv("UNIFIED_CLOUD_MODE", "").strip().lower() == "true"

app = FastAPI(title="FlashGate Order Service", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

metrics_app = make_asgi_app()
app.mount("/metrics", metrics_app)


class CreateOrderRequest(BaseModel):
    event_id: str
    name: str
    email: EmailStr


class PayOrderRequest(BaseModel):
    idempotency_key: str
    stripe_payment_method_id: str | None = None
    payment_intent_id: str | None = None


@app.on_event("startup")
async def startup():
    try:
        await setup_topology()
    except Exception as e:
        print(f"RabbitMQ setup failed (will retry): {e}")


async def _expire_pending_order(
    order: Order,
    event: Event | None,
    user_id: str,
    db: AsyncSession,
) -> None:
    """Atomically mark expired PENDING order, return inventory, and raise HTTP 410."""
    res = await db.execute(
        update(Order)
        .where(Order.id == order.id, Order.status == "PENDING")
        .values(status="EXPIRED")
    )
    if res.rowcount == 1:
        new_inv = await db.execute(
            update(Inventory)
            .where(Inventory.event_id == order.event_id)
            .values(available_count=Inventory.available_count + 1)
            .returning(Inventory.available_count)
        )
        new_count = new_inv.scalar()
        if new_count and new_count > 0 and event and event.status == "sold_out":
            event.status = "live"
            try:
                r = await get_redis()
                await r.delete(f"event:cache:{event.slug}")
            except Exception:
                pass

        event_id_str = str(order.event_id)
        released = await release_hold(event_id_str, user_id)
        if not released:
            await incr_inventory(event_id_str)
        await remove_active_user(event_id_str, user_id)

    await db.commit()
    raise HTTPException(status_code=410, detail="Order expired — join queue again")


@app.get("/orders/{order_id}")
async def get_order(
    order_id: str,
    user_id: str = Depends(get_current_buyer),
    db: AsyncSession = Depends(get_db),
):
    order = await db.get(Order, parse_uuid(order_id, "order_id"))
    if not order or str(order.user_id) != user_id:
        raise HTTPException(status_code=404, detail="Order not found")

    event = await db.get(Event, order.event_id)
    user = await db.get(User, order.user_id)

    return {
        "id": str(order.id),
        "order_ref": f"FG-{str(order.id)[:8].upper()}",
        "event_id": str(order.event_id),
        "event_name": event.name if event else None,
        "event_venue": event.venue if event else None,
        "event_starts_at": event.starts_at.isoformat() if event and event.starts_at else None,
        "price_paise": event.price_paise if event else 0,
        "status": order.status,
        "user_email": user.email if user else None,
        "user_name": user.name if user else None,
        "created_at": order.created_at.isoformat() if order.created_at else None,
        "confirmed_at": order.confirmed_at.isoformat() if order.confirmed_at else None,
        "expires_at": order.expires_at.isoformat() if order.expires_at else None,
        "idempotency_key": order.idempotency_key,
    }


@app.post("/orders")
async def create_order(
    body: CreateOrderRequest,
    user_id: str = Depends(get_current_buyer),
    db: AsyncSession = Depends(get_db),
):
    """
    Called after admission — attaches buyer details to existing PENDING hold order.
    """
    user_uuid = parse_uuid(user_id, "user_id")
    event_uuid = parse_uuid(body.event_id, "event_id")

    order = await db.scalar(
        select(Order).where(
            Order.user_id == user_uuid,
            Order.event_id == event_uuid,
            Order.status == "PENDING",
        )
    )
    if not order:
        raise HTTPException(status_code=404, detail="No active hold found for this event")

    user = await db.get(User, user_uuid)
    if user:
        if body.name:
            user.name = body.name
        if body.email and body.email != user.email:
            email_owner = await db.scalar(
                select(User).where(User.email == body.email, User.id != user.id)
            )
            if email_owner:
                raise HTTPException(status_code=409, detail="Email already in use by another account")
            user.email = body.email

    return {
        "order_id": str(order.id),
        "order_ref": f"FG-{str(order.id)[:8].upper()}",
        "event_id": str(order.event_id),
        "status": order.status,
        "expires_at": order.expires_at.isoformat() if order.expires_at else None,
        "idempotency_key": order.idempotency_key,
    }


@app.post("/orders/{order_id}/payment-intent")
async def create_payment_intent(
    order_id: str,
    user_id: str = Depends(get_current_buyer),
    db: AsyncSession = Depends(get_db),
):
    """Create a Stripe PaymentIntent (or local demo fallback) for a PENDING order."""
    order = await db.get(Order, parse_uuid(order_id, "order_id"))
    if not order or str(order.user_id) != user_id:
        raise HTTPException(status_code=404, detail="Order not found")
    if order.status != "PENDING":
        raise HTTPException(status_code=409, detail=f"Order in non-payable state: {order.status}")

    event = await db.get(Event, order.event_id)
    if order.expires_at and order.expires_at < datetime.now(timezone.utc):
        await _expire_pending_order(order, event, user_id, db)

    if not event:
        raise HTTPException(status_code=404, detail="Event not found")

    stripe_key = os.getenv("STRIPE_SECRET_KEY", "")
    publishable_key_hint = (
        os.getenv("STRIPE_PUBLISHABLE_KEY")
        or os.getenv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY")
        or None
    )

    if event.price_paise > 0 and is_real_stripe_key(stripe_key):
        stripe.api_key = stripe_key
        try:
            intent = await asyncio.to_thread(
                stripe.PaymentIntent.create,
                amount=event.price_paise,
                currency="inr",
                automatic_payment_methods={"enabled": True},
                idempotency_key=f"pi-{order.idempotency_key}",
                metadata={
                    "order_id": order_id,
                    "user_id": user_id,
                    "event_id": str(order.event_id),
                    "flashgate": "v2",
                },
            )
            return {
                "client_secret": intent.client_secret,
                "publishable_key_hint": publishable_key_hint,
                "mode": "stripe",
            }
        except stripe.error.StripeError as e:
            raise HTTPException(status_code=502, detail=f"Stripe error: {str(e)}")

    demo_enabled = os.getenv("ENABLE_DEMO_MODE", "false").strip().lower() == "true"
    if event.price_paise > 0 and is_production() and not demo_enabled:
        raise HTTPException(status_code=502, detail="Stripe secret key is not configured")

    return {
        "client_secret": f"demo_secret_{order_id}",
        "publishable_key_hint": None,
        "mode": "demo_fallback",
    }


@app.post("/orders/{order_id}/pay")
async def pay_order(
    order_id: str,
    body: PayOrderRequest,
    user_id: str = Depends(get_current_buyer),
    db: AsyncSession = Depends(get_db),
):
    """
    Idempotent payment. Uses idempotency_key from client — safe to retry.
    Free events skip Stripe and confirm immediately.
    """
    order = await db.get(Order, parse_uuid(order_id, "order_id"))
    if not order or str(order.user_id) != user_id:
        raise HTTPException(status_code=404, detail="Order not found")

    if order.status == "CONFIRMED":
        return {"status": "CONFIRMED", "order_id": order_id}

    if order.status != "PENDING":
        raise HTTPException(status_code=409, detail=f"Order in non-payable state: {order.status}")

    event = await db.get(Event, order.event_id)

    if order.expires_at and order.expires_at < datetime.now(timezone.utc):
        await _expire_pending_order(order, event, user_id, db)

    if not event:
        raise HTTPException(status_code=404, detail="Event not found")

    start = time.perf_counter()

    if event.price_paise == 0:
        order.status = "CONFIRMED"
        order.confirmed_at = datetime.now(timezone.utc)
        payment = Payment(
            order_id=order.id,
            status="FREE",
            idempotency_key=body.idempotency_key,
            amount_paise=0,
        )
        db.add(payment)
    else:
        if _is_unified_cloud_mode():
            from payment_service.main import ChargeRequest, execute_charge

            await execute_charge(
                ChargeRequest(
                    order_id=order_id,
                    amount_paise=event.price_paise,
                    payment_method_id=body.stripe_payment_method_id,
                    payment_intent_id=body.payment_intent_id,
                    idempotency_key=body.idempotency_key,
                    user_id=user_id,
                ),
                db,
            )
            order.status = "CONFIRMED"
            order.confirmed_at = datetime.now(timezone.utc)
        else:
            try:
                async with httpx.AsyncClient(timeout=10.0) as client:
                    response = await client.post(
                        f"{PAYMENT_SERVICE_URL}/payments/charge",
                        json={
                            "order_id": order_id,
                            "amount_paise": event.price_paise,
                            "payment_method_id": body.stripe_payment_method_id,
                            "payment_intent_id": body.payment_intent_id,
                            "idempotency_key": body.idempotency_key,
                            "user_id": user_id,
                        },
                        headers={"X-Internal-Secret": INTERNAL_SECRET},
                    )
                if response.status_code != 200:
                    raise HTTPException(status_code=payment_error(response), detail="Payment failed")

                order.status = "CONFIRMED"
                order.confirmed_at = datetime.now(timezone.utc)

            except httpx.TimeoutException:
                raise HTTPException(
                    status_code=503,
                    detail="Payment service unavailable — your hold is safe, try again in 30s",
                )
            except httpx.RequestError:
                raise HTTPException(
                    status_code=503,
                    detail="Payment service unavailable — your hold is safe, try again in 30s",
                )

    elapsed = time.perf_counter() - start
    payment_latency_seconds.observe(elapsed)

    await db.flush()

    await clear_hold_marker(str(order.event_id), user_id)
    await remove_active_user(str(order.event_id), user_id)

    order_throughput.labels(event_id=str(order.event_id)).inc()
    try:
        await publish_order_confirmed(order_id, str(order.event_id), user_id)
    except Exception as e:
        print(f"MQ publish failed (non-fatal): {e}")

    return {
        "status": "CONFIRMED",
        "order_id": order_id,
        "order_ref": f"FG-{order_id[:8].upper()}",
        "confirmed_at": order.confirmed_at.isoformat(),
    }


def payment_error(response: httpx.Response) -> int:
    if response.status_code == 402:
        return 402
    return 502


@app.post("/orders/{order_id}/cancel")
async def cancel_order(
    order_id: str,
    user_id: str = Depends(get_current_buyer),
    db: AsyncSession = Depends(get_db),
):
    order = await db.get(Order, parse_uuid(order_id, "order_id"))
    if not order or str(order.user_id) != user_id:
        raise HTTPException(status_code=404, detail="Order not found")
    if order.status != "PENDING":
        raise HTTPException(status_code=409, detail="Only PENDING orders can be cancelled")

    event_id_str = str(order.event_id)
    released_remotely = False
    if _is_unified_cloud_mode():
        try:
            from inventory_service.main import execute_cancel_hold

            await execute_cancel_hold(event_id_str, user_id, db)
            released_remotely = True
        except Exception as e:
            print(f"In-process hold release failed: {e}")
    else:
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.delete(
                    f"{INVENTORY_SERVICE_URL}/inventory/{event_id_str}/hold",
                    headers={
                        "X-Internal-Secret": INTERNAL_SECRET,
                        "X-User-Id": user_id,
                    },
                )
                released_remotely = resp.status_code == 200
        except Exception as e:
            print(f"Hold release via inventory service failed: {e}")

    if released_remotely:
        await db.refresh(order)
        if order.status == "PENDING":
            order.status = "CANCELLED"
    else:
        res = await db.execute(
            update(Order)
            .where(Order.id == order.id, Order.status == "PENDING")
            .values(status="CANCELLED")
        )
        if res.rowcount == 1:
            await release_hold(event_id_str, user_id)
            new_inv = await db.execute(
                update(Inventory)
                .where(Inventory.event_id == order.event_id)
                .values(available_count=Inventory.available_count + 1)
                .returning(Inventory.available_count)
            )
            new_count = new_inv.scalar()
            if new_count and new_count > 0:
                event = await db.get(Event, order.event_id)
                if event and event.status == "sold_out":
                    event.status = "live"

    await remove_active_user(event_id_str, user_id)
    return {"status": "CANCELLED", "order_id": order_id}


@app.get("/orders")
async def list_orders(
    user_id: str = Depends(get_current_buyer),
    db: AsyncSession = Depends(get_db),
):
    user_uuid = parse_uuid(user_id, "user_id")
    result = await db.execute(
        select(Order).where(Order.user_id == user_uuid).order_by(Order.created_at.desc()).limit(20)
    )
    orders = result.scalars().all()
    out = []
    for o in orders:
        event = await db.get(Event, o.event_id)
        out.append({
            "id": str(o.id),
            "order_ref": f"FG-{str(o.id)[:8].upper()}",
            "event_name": event.name if event else None,
            "status": o.status,
            "created_at": o.created_at.isoformat() if o.created_at else None,
        })
    return out


@app.get("/health")
async def health():
    return {"status": "ok", "service": "order"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8004, log_level="info")
