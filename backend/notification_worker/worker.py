"""
Notification Worker — aio-pika RabbitMQ consumer
Sends QR-coded email confirmations via Resend API (3k/month free).
Also sends organizer sell-out notification.
"""
import html
import os
import sys
import uuid
import base64
import asyncio
import json
import io
from datetime import datetime

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import aio_pika
import qrcode
import httpx
from sqlalchemy import select, func as sqlfunc

from shared.database import AsyncSessionLocal
from shared.models import Order, User, Event, Organizer, NotificationLog
from shared.metrics import email_sent_total, email_failed_total
from shared.redis_client import queue_depth

RESEND_API_KEY = os.getenv("RESEND_API_KEY", "re_placeholder_replace_me")
FROM_EMAIL = os.getenv("FROM_EMAIL", "FlashGate <tickets@flashgate.live>")
RABBITMQ_URL = os.getenv("RABBITMQ_URL", "amqp://guest:guest@localhost:5672/")
FRONTEND_URL = os.getenv("FRONTEND_URL", "https://flashgate.live")


def generate_qr_base64(data: str) -> str:
    """Generate QR code as base64 PNG — embedded directly in email HTML."""
    qr = qrcode.QRCode(
        version=1,
        error_correction=qrcode.constants.ERROR_CORRECT_H,
        box_size=10,
        border=4,
    )
    qr.add_data(data)
    qr.make(fit=True)
    img = qr.make_image(fill_color="black", back_color="white")
    buffer = io.BytesIO()
    img.save(buffer, format="PNG")
    buffer.seek(0)
    return base64.b64encode(buffer.read()).decode("utf-8")


def format_price(paise: int) -> str:
    if paise == 0:
        return "Free"
    return f"₹{paise / 100:.2f}"


def format_event_date(dt: datetime | None) -> str:
    """Cross-platform date formatting without glibc-specific %-I."""
    if not dt:
        return "TBD"
    hour = dt.strftime("%I").lstrip("0") or "12"
    return f"{dt.strftime('%A, %d %b %Y · ')}{hour}:{dt.strftime('%M %p')}"


async def send_confirmation_email(
    order_id: str, order_ref: str, event: Event,
    user: User, organizer: Organizer | None,
) -> str | None:
    """Send QR-coded confirmation email via Resend API."""
    qr_b64 = generate_qr_base64(f"FLASHGATE:{order_id}:{order_ref}")
    date_str = format_event_date(event.starts_at)

    safe_event_name = html.escape(event.name or "")
    safe_date_str = html.escape(date_str)
    safe_venue = html.escape(event.venue) if event.venue else ""
    safe_order_ref = html.escape(order_ref)
    safe_holder = html.escape(user.name or user.email or "")

    venue_html = (
        f"<div class='detail-row'><span class='detail-label'>Venue</span>"
        f"<span class='detail-value'>{safe_venue}</span></div>"
        if safe_venue
        else ""
    )

    body_html = f"""
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  * {{ margin: 0; padding: 0; box-sizing: border-box; }}
  body {{ background: #08080D; font-family: -apple-system, BlinkMacSystemFont, 'Inter', sans-serif; color: #EDEDF5; }}
  .container {{ max-width: 520px; margin: 40px auto; background: #0F0F17; border: 1px solid #2E2E3F; border-radius: 12px; overflow: hidden; }}
  .header {{ background: #08080D; padding: 32px; border-bottom: 1px solid #22222E; }}
  .logo {{ font-size: 18px; font-weight: 600; letter-spacing: -0.5px; color: #EDEDF5; }}
  .logo span {{ color: #4ADE80; }}
  .hero {{ padding: 40px 32px; text-align: center; }}
  .hero h1 {{ font-size: 28px; font-weight: 700; margin-bottom: 8px; }}
  .hero p {{ color: #9090AA; font-size: 15px; }}
  .qr-block {{ padding: 24px; text-align: center; background: #0F0F17; }}
  .qr-img {{ width: 200px; height: 200px; border-radius: 8px; }}
  .details {{ padding: 24px 32px; border-top: 1px solid #22222E; }}
  .detail-row {{ display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid #22222E; }}
  .detail-row:last-child {{ border-bottom: none; }}
  .detail-label {{ color: #9090AA; font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em; }}
  .detail-value {{ color: #EDEDF5; font-size: 14px; font-weight: 500; text-align: right; }}
  .order-ref {{ font-family: 'JetBrains Mono', monospace; font-size: 13px; color: #4ADE80; }}
  .footer {{ padding: 24px 32px; text-align: center; border-top: 1px solid #22222E; color: #55556A; font-size: 12px; }}
</style>
</head>
<body>
<div class="container">
  <div class="header">
    <div class="logo">Flash<span>Gate</span></div>
  </div>
  <div class="hero">
    <h1>You're going. ✓</h1>
    <p>Show this QR code at the venue.</p>
  </div>
  <div class="qr-block">
    <img class="qr-img" src="data:image/png;base64,{qr_b64}" alt="Ticket QR Code" />
  </div>
  <div class="details">
    <div class="detail-row">
      <span class="detail-label">Event</span>
      <span class="detail-value">{safe_event_name}</span>
    </div>
    <div class="detail-row">
      <span class="detail-label">Date</span>
      <span class="detail-value">{safe_date_str}</span>
    </div>
    {venue_html}
    <div class="detail-row">
      <span class="detail-label">Ticket</span>
      <span class="detail-value">General Admission · {format_price(event.price_paise)}</span>
    </div>
    <div class="detail-row">
      <span class="detail-label">Order ID</span>
      <span class="detail-value order-ref">{safe_order_ref}</span>
    </div>
    <div class="detail-row">
      <span class="detail-label">Holder</span>
      <span class="detail-value">{safe_holder}</span>
    </div>
  </div>
  <div class="footer">
    <p>Present this at the venue. Questions? Reply to this email.</p>
    <p style="margin-top: 8px;">— FlashGate</p>
  </div>
</div>
</body>
</html>
"""

    async with httpx.AsyncClient() as client:
        resp = await client.post(
            "https://api.resend.com/emails",
            headers={
                "Authorization": f"Bearer {RESEND_API_KEY}",
                "Content-Type": "application/json",
            },
            json={
                "from": FROM_EMAIL,
                "to": [user.email],
                "subject": f"Your ticket for {event.name} — {order_ref}",
                "html": body_html,
            },
            timeout=10.0,
        )
        if resp.status_code == 200:
            return resp.json().get("id")
        raise Exception(f"Resend API error: {resp.status_code} {resp.text}")


async def send_sellout_email(event: Event, organizer: Organizer, sold_count: int, remaining_queue: int) -> None:
    """Notify organizer when event sells out — with CSV export link."""
    buyers_url = f"{FRONTEND_URL}/org/events/{event.id}/buyers"
    safe_event_name = html.escape(event.name or "")
    safe_buyers_url = html.escape(buyers_url, quote=True)

    body_html = f"""
<!DOCTYPE html>
<html>
<head>
<style>
  body {{ font-family: -apple-system, BlinkMacSystemFont, 'Inter', sans-serif; background: #08080D; color: #EDEDF5; margin: 40px; }}
  .box {{ max-width: 520px; margin: 0 auto; background: #0F0F17; border: 1px solid #2E2E3F; border-radius: 12px; padding: 32px; }}
  h1 {{ font-size: 24px; margin-bottom: 16px; }}
  p {{ color: #9090AA; line-height: 1.6; margin-bottom: 12px; }}
  .stat {{ font-size: 32px; font-weight: 700; color: #4ADE80; }}
  .btn {{ display: inline-block; background: #2563EB; color: #fff; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: 500; margin-top: 16px; }}
</style>
</head>
<body>
<div class="box">
  <h1>🎉 {safe_event_name} just sold out</h1>
  <p>All <span class="stat">{sold_count}</span> tickets are sold.</p>
  <p>{remaining_queue} buyers are still in your waiting room.</p>
  <a href="{safe_buyers_url}" class="btn">Export buyer list CSV →</a>
  <p style="margin-top: 24px;">— FlashGate</p>
</div>
</body>
</html>
"""
    async with httpx.AsyncClient() as client:
        await client.post(
            "https://api.resend.com/emails",
            headers={
                "Authorization": f"Bearer {RESEND_API_KEY}",
                "Content-Type": "application/json",
            },
            json={
                "from": FROM_EMAIL,
                "to": [organizer.email],
                "subject": f"🎉 {event.name} just sold out",
                "html": body_html,
            },
            timeout=10.0,
        )


async def handle_order_confirmed_payload(order_id: str, event_id: str, user_id: str) -> None:
    """Send QR confirmation (and sellout notice) once per order."""
    async with AsyncSessionLocal() as db:
        order = await db.get(Order, uuid.UUID(order_id))
        if not order:
            print(f"Order {order_id} not found")
            return

        user = await db.get(User, uuid.UUID(user_id))
        event = await db.get(Event, uuid.UUID(event_id))
        if not event or not user:
            return

        organizer = await db.get(Organizer, event.organizer_id)
        order_ref = f"FG-{order_id[:8].upper()}"

        existing = await db.scalar(
            select(NotificationLog).where(
                NotificationLog.order_id == uuid.UUID(order_id),
                NotificationLog.type == "confirmation",
            )
        )
        if existing:
            print(f"Notification already sent for order {order_id}")
            return

        try:
            resend_id = await send_confirmation_email(order_id, order_ref, event, user, organizer)
            log = NotificationLog(
                order_id=uuid.UUID(order_id),
                type="confirmation",
                recipient=user.email,
                resend_id=resend_id,
            )
            db.add(log)
            await db.commit()
            email_sent_total.labels(type="confirmation").inc()
            print(f"Confirmation sent to {user.email} for order {order_ref}")

            if event.status == "sold_out" and organizer:
                sold = await db.scalar(
                    select(sqlfunc.count(Order.id)).where(
                        Order.event_id == uuid.UUID(event_id),
                        Order.status == "CONFIRMED",
                    )
                )
                q_depth = await queue_depth(event_id)
                await send_sellout_email(event, organizer, sold or 0, q_depth)
                email_sent_total.labels(type="sellout").inc()

        except Exception as e:
            email_failed_total.labels(type="confirmation").inc()
            print(f"Email failed for order {order_ref}: {e}")
            raise


async def process_order_confirmed(message: aio_pika.IncomingMessage) -> None:
    """Process order.confirmed message from RabbitMQ."""
    async with message.process(requeue=True):
        try:
            data = json.loads(message.body.decode())
            await handle_order_confirmed_payload(
                order_id=data["order_id"],
                event_id=data["event_id"],
                user_id=data["user_id"],
            )
        except json.JSONDecodeError as e:
            print(f"Invalid message body: {e}")


async def consume_notifications() -> None:
    """Run RabbitMQ consumer loop (supports amqp:// and amqps://)."""
    from shared.mq import get_rabbitmq_url

    mq_url = get_rabbitmq_url() or RABBITMQ_URL
    connection = await aio_pika.connect_robust(mq_url)
    try:
        channel = await connection.channel()
        await channel.set_qos(prefetch_count=5)

        queue = await channel.declare_queue("order.confirmed", durable=True)
        await queue.consume(process_order_confirmed)

        print("Notification worker ready — waiting for messages")
        await asyncio.Future()
    finally:
        await connection.close()


async def main():
    print("Notification worker starting...")
    await consume_notifications()


if __name__ == "__main__":
    asyncio.run(main())
