"""Telemetry revenue integrity, payment-intent/expiry lifecycle, stampede gate, and worker tests."""
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import httpx
import pytest

from shared.auth import create_access_token
from shared.database import get_db
from shared.models import Event, Inventory, Order, User
from shared.redis_client import init_inventory
from tests.conftest import make_mock_db


@pytest.mark.asyncio
async def test_telemetry_computes_revenue_strictly_from_confirmed_orders(fake_redis):
    from catalog_service.main import app

    org_uuid = uuid.uuid4()
    event_uuid = uuid.uuid4()
    event_id = str(event_uuid)

    event_obj = Event(
        id=event_uuid,
        organizer_id=org_uuid,
        name="Telemetry Drop",
        slug="telemetry-drop",
        total_inventory=100,
        price_paise=49900,
        status="live",
    )
    # 3 confirmed + 5 pending holds = 8 deducted from 100 => 92 available
    inv_obj = Inventory(event_id=event_uuid, available_count=92, version=8)

    await init_inventory(event_id, 92)
    await fake_redis.zadd(f"queue:{event_id}", {"q1": 1.0, "q2": 2.0})
    await fake_redis.sadd(f"active:{event_id}", "a1", "a2", "a3")
    heartbeat = "2026-12-09T17:15:00+00:00"
    await fake_redis.set("reaper:heartbeat", heartbeat)

    db = make_mock_db()

    async def _get(model, pk):
        if model is Event and pk == event_uuid:
            return event_obj
        if model is Inventory and pk == event_uuid:
            return inv_obj
        return None

    status_result = MagicMock()
    status_result.all.return_value = [
        ("CONFIRMED", 3),
        ("PENDING", 5),
        ("EXPIRED", 2),
        ("CANCELLED", 1),
    ]

    db.get.side_effect = _get
    db.execute.return_value = status_result

    async def _override_db():
        yield db

    org_token = create_access_token(str(org_uuid), "organizer")
    other_org_token = create_access_token(str(uuid.uuid4()), "organizer")

    app.dependency_overrides[get_db] = _override_db
    try:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # Non-owner organizer cannot view telemetry
            forbidden = await client.get(
                f"/org/events/{event_id}/telemetry",
                headers={"Authorization": f"Bearer {other_org_token}"},
            )
            assert forbidden.status_code == 404

            resp = await client.get(
                f"/org/events/{event_id}/telemetry",
                headers={"Authorization": f"Bearer {org_token}"},
            )
            assert resp.status_code == 200
            data = resp.json()

            assert data["event_id"] == event_id
            assert data["total_inventory"] == 100
            assert data["redis_available"] == 92
            assert data["postgres_available"] == 92
            assert data["in_sync"] is True
            assert data["confirmed_count"] == 3
            assert data["pending_holds_count"] == 5
            assert data["expired_reclaimed_count"] == 2
            assert data["cancelled_count"] == 1
            assert data["queue_depth"] == 2
            assert data["active_checkout_slots"] == 3
            assert data["oversell_count"] == 0
            # Strictly 3 CONFIRMED * 49900 (NOT 8 * 49900)
            assert data["revenue_paise"] == 3 * 49900
            assert data["reaper_last_run_iso"] == heartbeat
            assert "timestamp" in data
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_payment_intent_modes_and_expired_order_handling(fake_redis, monkeypatch):
    from order_service.main import app

    user_uuid = uuid.uuid4()
    event_uuid = uuid.uuid4()
    order_uuid = uuid.uuid4()

    order_obj = Order(
        id=order_uuid,
        user_id=user_uuid,
        event_id=event_uuid,
        status="PENDING",
        idempotency_key="idem-pi-1",
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=5),
    )
    event_obj = Event(
        id=event_uuid,
        organizer_id=uuid.uuid4(),
        name="Paid Drop",
        slug="paid-drop",
        total_inventory=10,
        price_paise=49900,
        status="live",
    )

    db = make_mock_db()

    async def _get(model, pk):
        if model is Order and pk == order_uuid:
            return order_obj
        if model is Event and pk == event_uuid:
            return event_obj
        return None

    db.get.side_effect = _get

    async def _override_db():
        yield db

    buyer_token = create_access_token(str(user_uuid), "buyer")
    app.dependency_overrides[get_db] = _override_db
    try:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. Placeholder Stripe key -> demo_fallback
            monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_your_key_here")
            fb = await client.post(
                f"/orders/{order_uuid}/payment-intent",
                headers={"Authorization": f"Bearer {buyer_token}"},
            )
            assert fb.status_code == 200
            assert fb.json()["mode"] == "demo_fallback"
            assert fb.json()["client_secret"] == f"demo_secret_{order_uuid}"

            # 2. Real Stripe key -> stripe mode
            monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_51RealTestKey123456")
            monkeypatch.setenv("STRIPE_PUBLISHABLE_KEY", "pk_test_51RealPubKey")
            monkeypatch.setattr(
                "stripe.PaymentIntent.create",
                MagicMock(return_value=SimpleNamespace(client_secret="pi_123_secret_456")),
            )
            live = await client.post(
                f"/orders/{order_uuid}/payment-intent",
                headers={"Authorization": f"Bearer {buyer_token}"},
            )
            assert live.status_code == 200
            assert live.json() == {
                "client_secret": "pi_123_secret_456",
                "publishable_key_hint": "pk_test_51RealPubKey",
                "mode": "stripe",
            }

            # 3. Expired PENDING order in /pay marks EXPIRED, commits, releases inventory, raises 410
            order_obj.expires_at = datetime.now(timezone.utc) - timedelta(seconds=10)
            await init_inventory(str(event_uuid), 9)
            await fake_redis.setex(f"hold:{user_uuid}:{event_uuid}", 60, "1")
            await fake_redis.sadd(f"active:{event_uuid}", str(user_uuid))

            exp_res = MagicMock()
            exp_res.rowcount = 1
            inv_res = MagicMock()
            inv_res.scalar.return_value = 10
            db.execute.side_effect = [exp_res, inv_res]

            pay_expired = await client.post(
                f"/orders/{order_uuid}/pay",
                json={"idempotency_key": "pay-exp-1"},
                headers={"Authorization": f"Bearer {buyer_token}"},
            )
            assert pay_expired.status_code == 410
            db.commit.assert_awaited()
            assert await fake_redis.get(f"inventory:{event_uuid}") == "10"
            assert await fake_redis.sismember(f"active:{event_uuid}", str(user_uuid)) is False
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_create_order_returns_409_when_email_taken_by_other_user(fake_redis):
    from order_service.main import app

    user_uuid = uuid.uuid4()
    other_uuid = uuid.uuid4()
    event_uuid = uuid.uuid4()
    order_obj = Order(
        id=uuid.uuid4(),
        user_id=user_uuid,
        event_id=event_uuid,
        status="PENDING",
        idempotency_key="idem-1",
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=5),
    )
    current_user = User(id=user_uuid, email="first@example.com", name="First")
    other_user = User(id=other_uuid, email="taken@example.com", name="Other")

    db = make_mock_db()
    db.scalar.side_effect = [order_obj, other_user]
    db.get.return_value = current_user

    async def _override_db():
        yield db

    buyer_token = create_access_token(str(user_uuid), "buyer")
    app.dependency_overrides[get_db] = _override_db
    try:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(
                "/orders",
                json={"event_id": str(event_uuid), "name": "New Name", "email": "taken@example.com"},
                headers={"Authorization": f"Bearer {buyer_token}"},
            )
            assert resp.status_code == 409
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_simulate_stampede_gating_and_validation(fake_redis, monkeypatch):
    from catalog_service.main import app

    org_uuid = uuid.uuid4()
    event_uuid = uuid.uuid4()
    event_obj = Event(
        id=event_uuid,
        organizer_id=org_uuid,
        name="Stampede Event",
        slug="stampede-event",
        total_inventory=100,
        price_paise=0,
        status="live",
    )

    db = make_mock_db()
    db.get.return_value = event_obj

    async def _override_db():
        yield db

    org_token = create_access_token(str(org_uuid), "organizer")
    app.dependency_overrides[get_db] = _override_db
    try:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            monkeypatch.setenv("ENABLE_DEMO_MODE", "false")
            disabled = await client.post(
                f"/org/events/{event_uuid}/simulate-stampede",
                json={"virtual_users": 50, "abandon_rate": 0.2},
                headers={"Authorization": f"Bearer {org_token}"},
            )
            assert disabled.status_code == 403

            monkeypatch.setenv("ENABLE_DEMO_MODE", "true")
            invalid_users = await client.post(
                f"/org/events/{event_uuid}/simulate-stampede",
                json={"virtual_users": 5, "abandon_rate": 0.2},
                headers={"Authorization": f"Bearer {org_token}"},
            )
            assert invalid_users.status_code == 422

            monkeypatch.setattr("catalog_service.main._run_stampede_simulation", AsyncMock())
            ok = await client.post(
                f"/org/events/{event_uuid}/simulate-stampede",
                json={"virtual_users": 80, "abandon_rate": 0.25},
                headers={"Authorization": f"Bearer {org_token}"},
            )
            assert ok.status_code == 202
            body = ok.json()
            assert body["started"] is True
            assert body["virtual_users"] == 80
            assert "simulation_id" in body
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_reaper_and_notification_worker_safety(fake_redis, monkeypatch):
    import reaper_worker.worker as reaper_mod
    import notification_worker.worker as notif_mod

    # 1. Notification worker date formatting & HTML escaping
    dt = datetime(2026, 12, 9, 9, 5, tzinfo=timezone.utc)
    formatted = notif_mod.format_event_date(dt)
    assert "9:05 AM" in formatted

    captured = {}

    class _FakeResp:
        status_code = 200

        @staticmethod
        def json():
            return {"id": "resend_123"}

    class _FakeAsyncClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, **kwargs):
            captured["json"] = kwargs["json"]
            return _FakeResp()

    monkeypatch.setattr(notif_mod.httpx, "AsyncClient", _FakeAsyncClient)
    ev = Event(
        id=uuid.uuid4(),
        organizer_id=uuid.uuid4(),
        name='<script>alert("xss")</script>',
        slug="xss",
        venue='<b>Hall</b>',
        starts_at=dt,
        total_inventory=10,
        price_paise=1000,
    )
    usr = User(id=uuid.uuid4(), email="buyer@example.com", name='<img src=x onerror=alert(1)>')
    resend_id = await notif_mod.send_confirmation_email(str(uuid.uuid4()), "FG-12345678", ev, usr, None)
    assert resend_id == "resend_123"
    assert "<script>" not in captured["json"]["html"]
    assert "&lt;script&gt;" in captured["json"]["html"]
    assert "&lt;img src=x" in captured["json"]["html"]

    # 2. Reaper worker heartbeat + active slot removal + inventory restoration
    event_uuid = uuid.uuid4()
    user_uuid = uuid.uuid4()
    order_obj = SimpleNamespace(id=uuid.uuid4(), event_id=event_uuid, user_id=user_uuid, status="PENDING")
    await init_inventory(str(event_uuid), 4)
    await fake_redis.sadd(f"active:{event_uuid}", str(user_uuid))

    db = make_mock_db()
    scalars_mock = MagicMock()
    scalars_mock.all.return_value = [order_obj]
    select_res = MagicMock()
    select_res.scalars.return_value = scalars_mock
    update_order_res = MagicMock()
    update_order_res.rowcount = 1
    update_inv_res = MagicMock()
    update_inv_res.scalar.return_value = 5

    db.execute.side_effect = [select_res, update_order_res, update_inv_res]
    db.get.return_value = None

    class _FakeSessionCtx:
        async def __aenter__(self):
            return db

        async def __aexit__(self, *args):
            return False

    monkeypatch.setattr(reaper_mod, "AsyncSessionLocal", _FakeSessionCtx)
    reaped = await reaper_mod.run_reaper_cycle(cycle=1)
    assert reaped == 1
    assert await fake_redis.get(f"inventory:{event_uuid}") == "5"
    assert await fake_redis.sismember(f"active:{event_uuid}", str(user_uuid)) is False
    assert await fake_redis.get("reaper:heartbeat") is not None


@pytest.mark.asyncio
async def test_pay_and_cancel_send_internal_secret_headers(fake_redis, monkeypatch):
    import order_service.main as order_mod
    from shared.auth import INTERNAL_SECRET

    user_uuid = uuid.uuid4()
    event_uuid = uuid.uuid4()
    order_uuid = uuid.uuid4()

    order_obj = Order(
        id=order_uuid,
        user_id=user_uuid,
        event_id=event_uuid,
        status="PENDING",
        idempotency_key="idem-pay-hdr",
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=5),
    )
    event_obj = Event(
        id=event_uuid,
        organizer_id=uuid.uuid4(),
        name="Paid Event",
        slug="paid-event",
        total_inventory=10,
        price_paise=49900,
        status="live",
    )

    db = make_mock_db()

    async def _get(model, pk):
        if model is Order and pk == order_uuid:
            return order_obj
        if model is Event and pk == event_uuid:
            return event_obj
        return None

    db.get.side_effect = _get

    recorded_calls = []

    class _FakeHttpxClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, **kwargs):
            recorded_calls.append(("POST", url, kwargs))
            return SimpleNamespace(status_code=200, json=lambda: {"status": "succeeded"})

        async def delete(self, url, **kwargs):
            recorded_calls.append(("DELETE", url, kwargs))
            return SimpleNamespace(status_code=200)

    async def _override_db():
        yield db

    transport = httpx.ASGITransport(app=order_mod.app)
    buyer_token = create_access_token(str(user_uuid), "buyer")
    order_mod.app.dependency_overrides[get_db] = _override_db
    try:
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            monkeypatch.setattr(order_mod.httpx, "AsyncClient", _FakeHttpxClient)
            monkeypatch.setattr(order_mod, "publish_order_confirmed", AsyncMock())

            pay_resp = await client.post(
                f"/orders/{order_uuid}/pay",
                json={"idempotency_key": "pay-1", "payment_intent_id": "pi_test_123"},
                headers={"Authorization": f"Bearer {buyer_token}"},
            )
            assert pay_resp.status_code == 200
            assert recorded_calls[0][0] == "POST"
            assert recorded_calls[0][1].endswith("/payments/charge")
            assert recorded_calls[0][2]["headers"]["X-Internal-Secret"] == INTERNAL_SECRET
            assert recorded_calls[0][2]["json"]["payment_intent_id"] == "pi_test_123"

            # Reset order to PENDING to test cancel_order internal headers
            order_obj.status = "PENDING"
            cancel_resp = await client.post(
                f"/orders/{order_uuid}/cancel",
                headers={"Authorization": f"Bearer {buyer_token}"},
            )
            assert cancel_resp.status_code == 200
            assert recorded_calls[1][0] == "DELETE"
            assert recorded_calls[1][1].endswith(f"/inventory/{event_uuid}/hold")
            assert recorded_calls[1][2]["headers"]["X-Internal-Secret"] == INTERNAL_SECRET
            assert recorded_calls[1][2]["headers"]["X-User-Id"] == str(user_uuid)
    finally:
        order_mod.app.dependency_overrides.clear()
