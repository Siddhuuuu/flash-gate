"""Inventory hold authorization, Lua double-hold prevention, rollback, and queue expiry tests."""
import time
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

import httpx
import pytest
from sqlalchemy.exc import IntegrityError

from shared.auth import INTERNAL_SECRET, create_access_token, create_admission_token
from shared.database import get_db
from shared.models import Event, Inventory, Order, User
from shared.redis_client import (
    INVENTORY_HOLD_SCRIPT,
    active_count,
    attempt_hold,
    get_inventory_count,
    get_queued_events,
    init_inventory,
    is_user_active,
    prune_expired_active,
    queue_depth,
    queue_join,
    release_hold,
)
from tests.conftest import make_mock_db


@pytest.mark.asyncio
async def test_inventory_hold_script_prevents_double_decrement_and_atomic_release(fake_redis):
    event_id = str(uuid.uuid4())
    user_id = str(uuid.uuid4())

    assert "EXISTS" in INVENTORY_HOLD_SCRIPT
    assert "return -2" in INVENTORY_HOLD_SCRIPT

    # Uninitialized event returns -1
    assert await attempt_hold(event_id, user_id) == -1

    await init_inventory(event_id, 2)

    # First hold succeeds and decrements 2 -> 1
    assert await attempt_hold(event_id, user_id, ttl_seconds=600) == 1
    assert await get_inventory_count(event_id) == 1

    # Duplicate hold returns -2 and does NOT decrement 1 -> 0
    assert await attempt_hold(event_id, user_id, ttl_seconds=600) == -2
    assert await get_inventory_count(event_id) == 1

    # Second buyer takes last remaining ticket 1 -> 0
    other_user = str(uuid.uuid4())
    assert await attempt_hold(event_id, other_user, ttl_seconds=600) == 1
    assert await get_inventory_count(event_id) == 0

    # Third buyer sees sold out (0), while existing holder still gets -2
    third_user = str(uuid.uuid4())
    assert await attempt_hold(event_id, third_user, ttl_seconds=600) == 0
    assert await attempt_hold(event_id, user_id, ttl_seconds=600) == -2

    # Atomic release_hold increments once and prevents double-release inflation
    assert await release_hold(event_id, user_id) is True
    assert await get_inventory_count(event_id) == 1
    assert await release_hold(event_id, user_id) is False
    assert await get_inventory_count(event_id) == 1


@pytest.mark.asyncio
async def test_create_hold_enforces_admission_token_and_active_user(fake_redis):
    from inventory_service.main import app

    event_id = str(uuid.uuid4())
    user_id = str(uuid.uuid4())
    buyer_jwt = create_access_token(user_id, "buyer")
    valid_admission_jwt = create_admission_token(user_id, event_id)
    wrong_event_admission = create_admission_token(user_id, str(uuid.uuid4()))
    wrong_user_admission = create_admission_token(str(uuid.uuid4()), event_id)

    db = make_mock_db()

    async def _override_db():
        yield db

    app.dependency_overrides[get_db] = _override_db
    try:
        transport = httpx.ASGITransport(app=app)
        headers = {"Authorization": f"Bearer {buyer_jwt}"}
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. Missing admission_token -> 403
            r1 = await client.post(f"/inventory/{event_id}/hold", json={}, headers=headers)
            assert r1.status_code == 403

            # 2. Forged admission_token -> 403
            r2 = await client.post(
                f"/inventory/{event_id}/hold",
                json={"admission_token": "forged.token.value"},
                headers=headers,
            )
            assert r2.status_code == 403

            # 3. Normal buyer JWT passed as admission_token -> 403
            r3 = await client.post(
                f"/inventory/{event_id}/hold",
                json={"admission_token": buyer_jwt},
                headers=headers,
            )
            assert r3.status_code == 403

            # 4. Mismatched event_id -> 403
            r4 = await client.post(
                f"/inventory/{event_id}/hold",
                json={"admission_token": wrong_event_admission},
                headers=headers,
            )
            assert r4.status_code == 403

            # 5. Mismatched user_id -> 403
            r5 = await client.post(
                f"/inventory/{event_id}/hold",
                json={"admission_token": wrong_user_admission},
                headers=headers,
            )
            assert r5.status_code == 403

            # 6. Valid admission_token, but user NOT active in Redis -> 403
            r6 = await client.post(
                f"/inventory/{event_id}/hold",
                json={"admission_token": valid_admission_jwt},
                headers=headers,
            )
            assert r6.status_code == 403
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_create_hold_rolls_back_redis_when_postgres_commit_fails(fake_redis):
    from inventory_service.main import app

    event_uuid = uuid.uuid4()
    user_uuid = uuid.uuid4()
    event_id = str(event_uuid)
    user_id = str(user_uuid)

    await init_inventory(event_id, 5)
    await fake_redis.sadd(f"active:{event_id}", user_id)

    event_obj = Event(
        id=event_uuid,
        organizer_id=uuid.uuid4(),
        name="Test Drop",
        slug="test-drop",
        total_inventory=5,
        price_paise=1000,
        status="live",
    )
    inv_obj = Inventory(event_id=event_uuid, available_count=5, version=0)
    user_obj = User(id=user_uuid, email="buyer@example.com")

    db = make_mock_db()

    async def _get(model, pk):
        if model is Event and pk == event_uuid:
            return event_obj
        if model is Inventory and pk == event_uuid:
            return inv_obj
        if model is User and pk == user_uuid:
            return user_obj
        return None

    exec_result = MagicMock()
    exec_result.scalar.return_value = 4

    db.get.side_effect = _get
    db.scalar.return_value = None
    db.execute.return_value = exec_result
    db.commit.side_effect = IntegrityError("insert", {}, Exception("uq_orders_pending_user_event"))

    async def _override_db():
        yield db

    buyer_jwt = create_access_token(user_id, "buyer")
    admission_jwt = create_admission_token(user_id, event_id)

    app.dependency_overrides[get_db] = _override_db
    try:
        transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(
                f"/inventory/{event_id}/hold",
                json={"admission_token": admission_jwt},
                headers={"Authorization": f"Bearer {buyer_jwt}"},
            )
            assert resp.status_code == 500
    finally:
        app.dependency_overrides.clear()

    # Redis inventory MUST have been rolled back to 5 and hold key deleted
    assert await get_inventory_count(event_id) == 5
    assert await fake_redis.exists(f"hold:{user_id}:{event_id}") == 0
    db.rollback.assert_awaited()


@pytest.mark.asyncio
async def test_active_exp_cleanup_unblocks_admission_capacity(fake_redis, monkeypatch):
    import admission_service.main as admission_mod

    monkeypatch.setenv("ADMISSION_CAPACITY", "2")
    event_id = str(uuid.uuid4())

    await queue_join(event_id, "user-1", 1000.0)
    await queue_join(event_id, "user-2", 1001.0)
    await queue_join(event_id, "user-3", 1002.0)

    assert event_id in await get_queued_events()

    # Cycle 1 admits first 2 users up to capacity=2
    await admission_mod.run_admitter_cycle()
    assert await active_count(event_id) == 2
    assert await is_user_active(event_id, "user-1") is True
    assert await is_user_active(event_id, "user-2") is True
    assert await is_user_active(event_id, "user-3") is False
    assert await queue_depth(event_id) == 1

    # Cycle 2 while active slots are valid leaves user-3 queued
    await admission_mod.run_admitter_cycle()
    assert await queue_depth(event_id) == 1

    # Expire user-1 and user-2 in active_exp:{event_id}
    past_ts = time.time() - 5.0
    fake_redis.zsets[f"active_exp:{event_id}"]["user-1"] = past_ts
    fake_redis.zsets[f"active_exp:{event_id}"]["user-2"] = past_ts

    # Cycle 3 prunes expired active slots, unblocks capacity, and admits user-3
    await admission_mod.run_admitter_cycle()
    assert await is_user_active(event_id, "user-1") is False
    assert await is_user_active(event_id, "user-2") is False
    assert await is_user_active(event_id, "user-3") is True
    assert await active_count(event_id) == 1
    assert await queue_depth(event_id) == 0
    # Empty event queue is removed from events:queued set
    assert event_id not in await get_queued_events()

    # Direct prune_expired_active check
    fake_redis.zsets[f"active_exp:{event_id}"]["user-3"] = time.time() - 1.0
    assert await prune_expired_active(event_id) == 1
    assert await active_count(event_id) == 0


@pytest.mark.asyncio
async def test_cancel_hold_internal_secret_and_active_slot_cleanup(fake_redis):
    from inventory_service.main import app

    event_uuid = uuid.uuid4()
    user_uuid = uuid.uuid4()
    event_id = str(event_uuid)
    user_id = str(user_uuid)

    await init_inventory(event_id, 4)
    await fake_redis.setex(f"hold:{user_id}:{event_id}", 600, "1")
    await fake_redis.sadd(f"active:{event_id}", user_id)
    await fake_redis.zadd(f"active_exp:{event_id}", {user_id: time.time() + 600})

    order_obj = SimpleNamespace(id=uuid.uuid4(), user_id=user_uuid, event_id=event_uuid, status="PENDING")
    inv_obj = Inventory(event_id=event_uuid, available_count=4, version=1)
    event_obj = Event(
        id=event_uuid,
        organizer_id=uuid.uuid4(),
        name="Drop",
        slug="drop",
        total_inventory=5,
        price_paise=0,
        status="live",
    )

    db = make_mock_db()
    db.scalar.return_value = order_obj

    async def _get(model, pk):
        if model is Inventory:
            return inv_obj
        if model is Event:
            return event_obj
        return None

    db.get.side_effect = _get

    cancel_order_res = MagicMock()
    cancel_order_res.rowcount = 1
    inv_res = MagicMock()
    inv_res.scalar.return_value = 5
    db.execute.side_effect = [cancel_order_res, inv_res]

    async def _override_db():
        yield db

    app.dependency_overrides[get_db] = _override_db
    try:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            bad = await client.delete(
                f"/inventory/{event_id}/hold",
                headers={"X-Internal-Secret": "invalid", "X-User-Id": user_id},
            )
            assert bad.status_code == 403

            ok = await client.delete(
                f"/inventory/{event_id}/hold",
                headers={"X-Internal-Secret": INTERNAL_SECRET, "X-User-Id": user_id},
            )
            assert ok.status_code == 200
            assert await get_inventory_count(event_id) == 5
            assert await is_user_active(event_id, user_id) is False
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_create_hold_handles_lua_minus2_and_queue_rate_limits_and_tokens(fake_redis, monkeypatch):
    from inventory_service.main import app as inv_app
    from admission_service.main import app as adm_app

    event_uuid = uuid.uuid4()
    user_uuid = uuid.uuid4()
    event_id = str(event_uuid)
    user_id = str(user_uuid)

    buyer_jwt = create_access_token(user_id, "buyer")
    admission_jwt = create_admission_token(user_id, event_id)

    # 1. Queue join rate limiting (per-user) and admission_token when active
    monkeypatch.setenv("QUEUE_USER_RATE_LIMIT", "2")
    monkeypatch.setenv("QUEUE_IP_RATE_LIMIT", "100")

    transport_adm = httpx.ASGITransport(app=adm_app)
    async with httpx.AsyncClient(transport=transport_adm, base_url="http://test") as client:
        j1 = await client.post(f"/queue/{event_id}/join", headers={"Authorization": f"Bearer {buyer_jwt}"})
        assert j1.status_code == 200
        assert j1.json()["status"] == "queued"

        # Mark active so next join & status return status="admitted" + admission_token
        await fake_redis.sadd(f"active:{event_id}", user_id)
        j2 = await client.post(f"/queue/{event_id}/join", headers={"Authorization": f"Bearer {buyer_jwt}"})
        assert j2.status_code == 200
        assert j2.json()["status"] == "admitted"
        assert "admission_token" in j2.json()

        # 3rd join exceeds QUEUE_USER_RATE_LIMIT=2 -> 429
        j3 = await client.post(f"/queue/{event_id}/join", headers={"Authorization": f"Bearer {buyer_jwt}"})
        assert j3.status_code == 429

        st = await client.get(f"/queue/{event_id}/status", headers={"Authorization": f"Bearer {buyer_jwt}"})
        assert st.status_code == 200
        assert st.json()["status"] == "admitted"
        assert "admission_token" in st.json()

    # 2. Inventory create_hold handles attempt_hold returning -2 when no DB order exists -> 409
    await init_inventory(event_id, 3)
    await fake_redis.setex(f"hold:{user_id}:{event_id}", 600, "1")
    event_obj = Event(
        id=event_uuid,
        organizer_id=uuid.uuid4(),
        name="Drop",
        slug="drop",
        total_inventory=3,
        price_paise=0,
        status="live",
    )
    db = make_mock_db()
    db.get.return_value = event_obj
    db.scalar.return_value = None

    async def _override_db():
        yield db

    inv_app.dependency_overrides[get_db] = _override_db
    try:
        transport_inv = httpx.ASGITransport(app=inv_app)
        async with httpx.AsyncClient(transport=transport_inv, base_url="http://test") as client:
            resp = await client.post(
                f"/inventory/{event_id}/hold",
                json={"admission_token": admission_jwt},
                headers={"Authorization": f"Bearer {buyer_jwt}"},
            )
            assert resp.status_code == 409
    finally:
        inv_app.dependency_overrides.clear()
