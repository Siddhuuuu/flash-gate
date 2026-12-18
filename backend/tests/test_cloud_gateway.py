"""Tests for unified cloud_gateway routing, Neon/Upstash cloud drivers, and in-process fallbacks."""
import asyncio
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import httpx
import pytest
from redis.exceptions import NoScriptError

from shared.auth import create_access_token
from shared.database import get_db, normalize_database_url
from shared.models import Event, Order
from shared.redis_client import attempt_hold, release_hold
from tests.conftest import make_mock_db


def test_normalize_database_url_handles_neon_and_ssl():
    clean, connect_args = normalize_database_url(
        "postgresql://user:pass@ep-cool-pooler.ap-southeast-1.aws.neon.tech/neondb"
        "?sslmode=require&channel_binding=require"
    )
    assert clean == "postgresql+asyncpg://user:pass@ep-cool-pooler.ap-southeast-1.aws.neon.tech/neondb"
    assert connect_args == {"ssl": True}

    clean_pg, args_pg = normalize_database_url("postgres://u:p@db.example.com:5432/app?application_name=fg")
    assert clean_pg == "postgresql+asyncpg://u:p@db.example.com:5432/app?application_name=fg"
    assert args_pg == {}

    clean_disabled, args_disabled = normalize_database_url(
        ' "postgresql://u:p@ep-test.neon.tech/neondb?sslmode=disable" '
    )
    assert clean_disabled == "postgresql+asyncpg://u:p@ep-test.neon.tech/neondb"
    assert args_disabled == {}


def test_get_redis_url_upgrades_upstash_to_tls_and_strips_quotes(monkeypatch):
    from shared.redis_client import get_redis_url

    monkeypatch.setenv("REDIS_URL", ' "redis://default:tok@eu1-foo.upstash.io:6379" ')
    assert get_redis_url() == "rediss://default:tok@eu1-foo.upstash.io:6379"


@pytest.mark.asyncio
async def test_cloud_gateway_routes_and_hides_internal_payments():
    from cloud_gateway.main import app

    route_paths = {getattr(r, "path", "") for r in app.routes}
    assert "/health" in route_paths
    assert "/events" in route_paths
    assert "/queue/{event_id}/join" in route_paths
    assert "/queue/{event_id}/ws" in route_paths
    assert "/inventory/{event_id}/hold" in route_paths
    assert "/orders/{order_id}/pay" in route_paths
    assert "/payments/charge" not in route_paths
    assert "/payments/{order_id}" not in route_paths

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        health = await client.get("/health")
        assert health.status_code == 200
        assert health.json() == {"status": "ok", "mode": "cloud_unified"}

        hidden = await client.post("/payments/charge", json={})
        assert hidden.status_code == 404


@pytest.mark.asyncio
async def test_redis_lua_noscript_auto_reloads_scripts(fake_redis):
    await fake_redis.set("inventory:evt-ns", "3")
    calls = {"hold": 0, "release": 0}
    orig_register = fake_redis.register_script

    def flaky_register(script_text: str):
        real_script = orig_register(script_text)

        async def _wrapper(keys, args=None):
            key_tag = "hold" if "DECR" in script_text else "release"
            calls[key_tag] += 1
            if calls[key_tag] == 1:
                raise NoScriptError("NOSCRIPT No matching script")
            return await real_script(keys=keys, args=args)

        return _wrapper

    fake_redis.register_script = flaky_register

    granted = await attempt_hold("evt-ns", "user-ns", ttl_seconds=60)
    assert granted == 1
    assert calls["hold"] == 2
    assert await fake_redis.get("inventory:evt-ns") == "2"

    released = await release_hold("evt-ns", "user-ns")
    assert released is True
    assert calls["release"] == 2
    assert await fake_redis.get("inventory:evt-ns") == "3"


@pytest.mark.asyncio
async def test_mq_in_process_handler_when_rabbitmq_disabled(monkeypatch):
    import shared.mq as mq

    monkeypatch.setenv("UNIFIED_CLOUD_MODE", "true")
    monkeypatch.delenv("RABBITMQ_URL", raising=False)
    assert mq.get_rabbitmq_url() is None

    received: list[tuple[str, str, str]] = []

    async def _handler(order_id: str, event_id: str, user_id: str):
        received.append((order_id, event_id, user_id))

    mq.set_in_process_order_confirmed_handler(_handler)
    try:
        await mq.setup_topology()
        await mq.publish_order_confirmed("ord-1", "evt-1", "usr-1")
        await asyncio.sleep(0.05)
        assert received == [("ord-1", "evt-1", "usr-1")]
    finally:
        mq.set_in_process_order_confirmed_handler(None)


@pytest.mark.asyncio
async def test_pay_order_in_unified_cloud_mode_uses_in_process_charge(fake_redis, monkeypatch):
    from cloud_gateway.main import app
    import payment_service.main as payment_main

    monkeypatch.setenv("UNIFIED_CLOUD_MODE", "true")
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_your_key_here")
    monkeypatch.delenv("RABBITMQ_URL", raising=False)

    user_uuid = uuid.uuid4()
    event_uuid = uuid.uuid4()
    order_uuid = uuid.uuid4()

    order_obj = Order(
        id=order_uuid,
        user_id=user_uuid,
        event_id=event_uuid,
        status="PENDING",
        idempotency_key="idem-cloud-1",
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=8),
    )
    event_obj = Event(
        id=event_uuid,
        organizer_id=uuid.uuid4(),
        name="Cloud Unified Drop",
        slug="cloud-unified-drop",
        total_inventory=50,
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

    mock_execute_charge = AsyncMock(
        return_value={"status": "succeeded", "payment_id": str(uuid.uuid4()), "stripe_intent_id": "demo_pi_cloud"}
    )
    monkeypatch.setattr(payment_main, "execute_charge", mock_execute_charge)

    async def _override_db():
        yield db

    buyer_token = create_access_token(str(user_uuid), "buyer")
    app.dependency_overrides[get_db] = _override_db
    try:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            res = await client.post(
                f"/orders/{order_uuid}/pay",
                json={"idempotency_key": "idem-cloud-1"},
                headers={"Authorization": f"Bearer {buyer_token}"},
            )
            assert res.status_code == 200
            assert res.json()["status"] == "CONFIRMED"
            mock_execute_charge.assert_awaited_once()
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_unified_reaper_idle_skips_postgres_until_hold_activity(fake_redis, monkeypatch):
    import reaper_worker.worker as reaper_mod
    from shared.utils import clear_hold_activity, mark_hold_activity

    monkeypatch.setenv("UNIFIED_CLOUD_MODE", "true")
    monkeypatch.setenv("REAPER_INTERVAL", "5")
    monkeypatch.setenv("IDLE_REAPER_INTERVAL", "30")

    clear_hold_activity()
    db_cycles = AsyncMock(return_value=0)
    monkeypatch.setattr(reaper_mod, "run_reaper_cycle", db_cycles)

    # Speed up asyncio.sleep inside reaper_loop during the active pass
    real_sleep = asyncio.sleep

    async def fast_sleep(_delay: float):
        await real_sleep(0.01)

    monkeypatch.setattr(reaper_mod.asyncio, "sleep", fast_sleep)

    task = asyncio.create_task(reaper_mod.reaper_loop())
    try:
        # While idle, Postgres cycle must NOT run, while Redis heartbeat is written
        await real_sleep(0.05)
        assert db_cycles.await_count == 0
        assert await fake_redis.get("reaper:heartbeat") is not None

        # Recording hold activity immediately wakes reaper and triggers DB reap cycle
        mark_hold_activity(120)
        await real_sleep(0.05)
        assert db_cycles.await_count >= 1
    finally:
        clear_hold_activity()
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
