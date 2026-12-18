"""RabbitMQ client — at-least-once delivery with DLQ and in-process cloud fallback."""
import asyncio
import json
import os
from typing import Awaitable, Callable
import aio_pika
from aio_pika import Message, DeliveryMode

RABBITMQ_URL = os.getenv("RABBITMQ_URL", "amqp://guest:guest@localhost:5672/")

# Exchange / queue names
ORDER_EXCHANGE = "flashgate.orders"
ORDER_CONFIRMED_QUEUE = "order.confirmed"
ORDER_CONFIRMED_ROUTING_KEY = "order.confirmed"

NOTIFICATION_EXCHANGE = "flashgate.notifications"
NOTIFICATION_QUEUE = "notification.send"

DEAD_LETTER_EXCHANGE = "flashgate.dlx"
DEAD_LETTER_QUEUE = "order.dlq"

_connection: aio_pika.abc.AbstractRobustConnection | None = None
_channel: aio_pika.abc.AbstractChannel | None = None
_in_process_handler: Callable[[str, str, str], Awaitable[None]] | None = None
_in_process_tasks: set[asyncio.Task] = set()


def get_rabbitmq_url() -> str | None:
    """
    Return configured AMQP/AMQPS URL, or None when RabbitMQ is disabled
    (e.g. empty RABBITMQ_URL or unset while UNIFIED_CLOUD_MODE=true).
    """
    raw = os.getenv("RABBITMQ_URL")
    if raw is not None:
        cleaned = raw.strip().strip('"').strip("'")
        return cleaned or None
    if os.getenv("UNIFIED_CLOUD_MODE", "").strip().lower() == "true":
        return None
    return RABBITMQ_URL


def set_in_process_order_confirmed_handler(
    handler: Callable[[str, str, str], Awaitable[None]] | None,
) -> None:
    """Register an async fallback handler for unified cloud mode without RabbitMQ."""
    global _in_process_handler
    _in_process_handler = handler


async def _run_in_process_handler(order_id: str, event_id: str, user_id: str) -> None:
    if _in_process_handler is None:
        return
    try:
        await _in_process_handler(order_id, event_id, user_id)
    except Exception as exc:
        print(f"In-process notification error for order {order_id}: {exc}")


def _dispatch_in_process(order_id: str, event_id: str, user_id: str) -> None:
    if _in_process_handler is None:
        return
    task = asyncio.create_task(_run_in_process_handler(order_id, event_id, user_id))
    _in_process_tasks.add(task)
    task.add_done_callback(_in_process_tasks.discard)


async def get_connection() -> aio_pika.abc.AbstractRobustConnection:
    global _connection
    url = get_rabbitmq_url()
    if not url:
        raise RuntimeError("RabbitMQ is disabled")
    if _connection is None or _connection.is_closed:
        _connection = await aio_pika.connect_robust(url)
    return _connection


async def get_channel() -> aio_pika.abc.AbstractChannel:
    global _channel
    conn = await get_connection()
    if _channel is None or _channel.is_closed:
        _channel = await conn.channel()
        await _channel.set_qos(prefetch_count=10)
    return _channel


async def setup_topology() -> None:
    """Declare exchanges and queues on startup (no-op if RabbitMQ is disabled)."""
    if not get_rabbitmq_url():
        print("RabbitMQ disabled — using in-process notification dispatch")
        return
    ch = await get_channel()

    # Dead-letter exchange + queue
    dlx = await ch.declare_exchange(DEAD_LETTER_EXCHANGE, aio_pika.ExchangeType.DIRECT, durable=True)
    dlq = await ch.declare_queue(DEAD_LETTER_QUEUE, durable=True)
    await dlq.bind(dlx, routing_key="dlq")

    # Order exchange + queue (with DLX fallback)
    order_exchange = await ch.declare_exchange(ORDER_EXCHANGE, aio_pika.ExchangeType.DIRECT, durable=True)
    order_queue = await ch.declare_queue(
        ORDER_CONFIRMED_QUEUE,
        durable=True,
        arguments={
            "x-dead-letter-exchange": DEAD_LETTER_EXCHANGE,
            "x-dead-letter-routing-key": "dlq",
            "x-message-ttl": 86400000,  # 24h
        },
    )
    await order_queue.bind(order_exchange, routing_key=ORDER_CONFIRMED_ROUTING_KEY)

    # Notification exchange + queue
    notif_exchange = await ch.declare_exchange(NOTIFICATION_EXCHANGE, aio_pika.ExchangeType.DIRECT, durable=True)
    notif_queue = await ch.declare_queue(
        NOTIFICATION_QUEUE,
        durable=True,
        arguments={"x-dead-letter-exchange": DEAD_LETTER_EXCHANGE},
    )
    await notif_queue.bind(notif_exchange, routing_key="notification.send")


async def publish_order_confirmed(order_id: str, event_id: str, user_id: str) -> None:
    if not get_rabbitmq_url():
        _dispatch_in_process(order_id, event_id, user_id)
        return
    try:
        ch = await get_channel()
        exchange = await ch.get_exchange(ORDER_EXCHANGE)
        body = json.dumps({
            "order_id": order_id,
            "event_id": event_id,
            "user_id": user_id,
        }).encode()
        await exchange.publish(
            Message(body, delivery_mode=DeliveryMode.PERSISTENT),
            routing_key=ORDER_CONFIRMED_ROUTING_KEY,
        )
    except Exception as exc:
        if _in_process_handler is not None:
            print(f"RabbitMQ publish failed ({exc}); dispatching notification in-process")
            _dispatch_in_process(order_id, event_id, user_id)
            return
        raise


async def close() -> None:
    global _connection, _channel
    if _in_process_tasks:
        await asyncio.gather(*list(_in_process_tasks), return_exceptions=True)
        _in_process_tasks.clear()
    if _channel and not _channel.is_closed:
        await _channel.close()
    _channel = None
    if _connection and not _connection.is_closed:
        await _connection.close()
    _connection = None
