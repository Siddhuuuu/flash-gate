"""
Payment Service — FastAPI (internal-only)
Stripe test mode with idempotency keys — double-charge impossible.
Routes: POST /payments/charge, GET /payments/{order_id}
"""
import asyncio
import os
import sys
import uuid
import time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import stripe
from fastapi import FastAPI, HTTPException, Depends
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from prometheus_client import make_asgi_app

from shared.auth import get_cors_origins, verify_internal_secret, is_production
from shared.database import get_db
from shared.models import Payment
from shared.metrics import payment_latency_seconds
from shared.utils import parse_uuid, is_real_stripe_key

STRIPE_SECRET_KEY = os.getenv("STRIPE_SECRET_KEY", "sk_test_placeholder_replace_me")
stripe.api_key = STRIPE_SECRET_KEY

app = FastAPI(title="FlashGate Payment Service", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

metrics_app = make_asgi_app()
app.mount("/metrics", metrics_app)


class ChargeRequest(BaseModel):
    order_id: str
    amount_paise: int
    payment_method_id: str | None = None
    payment_intent_id: str | None = None
    idempotency_key: str
    user_id: str


async def execute_charge(body: ChargeRequest, db: AsyncSession) -> dict:
    """
    Idempotent Stripe charge execution (safe for direct in-process or HTTP execution).
    Uses idempotency_key — double-charge impossible.
    """
    order_uuid = parse_uuid(body.order_id, "order_id")

    existing = await db.scalar(
        select(Payment).where(Payment.idempotency_key == body.idempotency_key)
    )
    if existing:
        return {
            "status": existing.status,
            "payment_id": str(existing.id),
            "stripe_intent_id": existing.stripe_payment_intent_id,
        }

    start = time.perf_counter()

    if body.amount_paise == 0:
        payment = Payment(
            order_id=order_uuid,
            status="FREE",
            idempotency_key=body.idempotency_key,
            amount_paise=0,
        )
        db.add(payment)
        await db.flush()
        return {"status": "FREE", "payment_id": str(payment.id)}

    stripe_key = os.getenv("STRIPE_SECRET_KEY", STRIPE_SECRET_KEY)
    if not is_real_stripe_key(stripe_key):
        demo_enabled = os.getenv("ENABLE_DEMO_MODE", "false").strip().lower() == "true"
        if is_production() and not demo_enabled:
            raise HTTPException(status_code=502, detail="Stripe secret key is not configured")

        demo_intent_id = body.payment_intent_id or f"demo_pi_{uuid.uuid4().hex[:16]}"
        payment = Payment(
            order_id=order_uuid,
            stripe_payment_intent_id=demo_intent_id,
            status="succeeded",
            idempotency_key=body.idempotency_key,
            amount_paise=body.amount_paise,
        )
        db.add(payment)
        await db.flush()
        payment_latency_seconds.observe(time.perf_counter() - start)
        return {
            "status": "succeeded",
            "payment_id": str(payment.id),
            "stripe_intent_id": demo_intent_id,
        }

    stripe.api_key = stripe_key
    try:
        if body.payment_intent_id:
            intent = await asyncio.to_thread(stripe.PaymentIntent.retrieve, body.payment_intent_id)
            if intent.amount is not None and int(intent.amount) < body.amount_paise:
                raise HTTPException(status_code=402, detail="PaymentIntent amount mismatch")
        else:
            if not body.payment_method_id:
                raise HTTPException(status_code=402, detail="Payment method or PaymentIntent required")
            intent = await asyncio.to_thread(
                stripe.PaymentIntent.create,
                amount=body.amount_paise,
                currency="inr",
                payment_method=body.payment_method_id,
                confirm=True,
                automatic_payment_methods={"enabled": True, "allow_redirects": "never"},
                idempotency_key=body.idempotency_key,
                metadata={
                    "order_id": body.order_id,
                    "user_id": body.user_id,
                    "flashgate": "v2",
                },
            )

        payment_latency_seconds.observe(time.perf_counter() - start)

        payment = Payment(
            order_id=order_uuid,
            stripe_payment_intent_id=intent.id,
            status=intent.status,
            idempotency_key=body.idempotency_key,
            amount_paise=body.amount_paise,
        )
        db.add(payment)
        await db.flush()

        if intent.status == "succeeded":
            return {
                "status": "succeeded",
                "payment_id": str(payment.id),
                "stripe_intent_id": intent.id,
            }
        raise HTTPException(status_code=402, detail=f"Payment not succeeded: {intent.status}")

    except stripe.error.CardError as e:
        raise HTTPException(status_code=402, detail=str(e.user_message))
    except stripe.error.StripeError as e:
        raise HTTPException(status_code=502, detail=f"Stripe error: {str(e)}")


@app.post("/payments/charge")
async def charge(
    body: ChargeRequest,
    _: None = Depends(verify_internal_secret),
    db: AsyncSession = Depends(get_db),
):
    """Internal-only HTTP wrapper around execute_charge."""
    return await execute_charge(body, db)


@app.get("/payments/{order_id}")
async def get_payment(
    order_id: str,
    _: None = Depends(verify_internal_secret),
    db: AsyncSession = Depends(get_db),
):
    order_uuid = parse_uuid(order_id, "order_id")
    payment = await db.scalar(
        select(Payment).where(Payment.order_id == order_uuid)
    )
    if not payment:
        raise HTTPException(status_code=404, detail="Payment not found")
    return {
        "id": str(payment.id),
        "order_id": str(payment.order_id),
        "stripe_intent_id": payment.stripe_payment_intent_id,
        "status": payment.status,
        "amount_paise": payment.amount_paise,
    }


@app.get("/health")
async def health():
    return {"status": "ok", "service": "payment"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8005, log_level="info")
