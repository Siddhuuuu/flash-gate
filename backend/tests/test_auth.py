"""Auth, password hashing, admission token scope, CORS, and internal-secret tests."""
import uuid
from datetime import timedelta

import httpx
import pytest
from fastapi import HTTPException

from shared.auth import (
    INTERNAL_SECRET,
    create_access_token,
    create_admission_token,
    get_cors_origins,
    hash_password,
    verify_admission_token,
    verify_internal_secret,
    verify_password,
)
from shared.database import get_db
from shared.models import Organizer, User
from tests.conftest import make_mock_db


@pytest.mark.asyncio
async def test_buyer_register_hashes_password_and_login_rejects_wrong_password(fake_redis):
    from catalog_service.main import app

    stored_users: dict[str, User] = {}
    db = make_mock_db()

    def _add(obj):
        if isinstance(obj, User):
            if obj.id is None:
                obj.id = uuid.uuid4()
            stored_users[obj.email] = obj

    async def _scalar(stmt):
        text_sql = str(stmt)
        if "users" in text_sql:
            # Look up by email extracted from compiled params
            params = stmt.compile().params
            email = next(iter(params.values()), None)
            return stored_users.get(email)
        return None

    db.add.side_effect = _add
    db.scalar.side_effect = _scalar

    async def _override_db():
        yield db

    app.dependency_overrides[get_db] = _override_db
    try:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            reg = await client.post(
                "/auth/register",
                json={"email": "alice@example.com", "name": "Alice", "password": "strong-password-123"},
            )
            assert reg.status_code == 201
            tokens = reg.json()
            assert "access_token" in tokens

            saved_user = stored_users["alice@example.com"]
            assert saved_user.password_hash is not None
            assert saved_user.password_hash != "strong-password-123"
            assert verify_password("strong-password-123", saved_user.password_hash)

            # Wrong password must be rejected with 401
            bad_login = await client.post(
                "/auth/login",
                json={"email": "alice@example.com", "password": "wrong-password"},
            )
            assert bad_login.status_code == 401

            # Legacy user with no password_hash must also be rejected with 401
            stored_users["legacy@example.com"] = User(
                id=uuid.uuid4(),
                email="legacy@example.com",
                name="Legacy",
                password_hash=None,
            )
            legacy_login = await client.post(
                "/auth/login",
                json={"email": "legacy@example.com", "password": "anything"},
            )
            assert legacy_login.status_code == 401

            # Correct password succeeds
            good_login = await client.post(
                "/auth/login",
                json={"email": "alice@example.com", "password": "strong-password-123"},
            )
            assert good_login.status_code == 200
            assert "access_token" in good_login.json()
    finally:
        app.dependency_overrides.clear()


def test_admission_token_scope_and_claim_validation():
    user_id = str(uuid.uuid4())
    event_id = str(uuid.uuid4())

    token = create_admission_token(user_id, event_id)
    claims = verify_admission_token(token, event_id, user_id)
    assert claims["scope"] == "admission"
    assert claims["event_id"] == event_id
    assert claims["sub"] == user_id

    # Regular buyer access token lacks scope="admission" -> 403
    regular_token = create_access_token(user_id, "buyer")
    with pytest.raises(HTTPException) as exc_info:
        verify_admission_token(regular_token, event_id, user_id)
    assert exc_info.value.status_code == 403

    # Mismatched event_id -> 403
    with pytest.raises(HTTPException) as exc_info:
        verify_admission_token(token, str(uuid.uuid4()), user_id)
    assert exc_info.value.status_code == 403

    # Mismatched user_id -> 403
    with pytest.raises(HTTPException) as exc_info:
        verify_admission_token(token, event_id, str(uuid.uuid4()))
    assert exc_info.value.status_code == 403

    # Expired admission token -> 403
    expired = create_admission_token(user_id, event_id, expires_delta=timedelta(seconds=-5))
    with pytest.raises(HTTPException) as exc_info:
        verify_admission_token(expired, event_id, user_id)
    assert exc_info.value.status_code == 403

    # Forged signature -> 403
    with pytest.raises(HTTPException) as exc_info:
        verify_admission_token("forged.jwt.token", event_id, user_id)
    assert exc_info.value.status_code == 403


@pytest.mark.asyncio
async def test_payment_service_rejects_missing_or_invalid_internal_secret(fake_redis):
    from payment_service.main import app

    db = make_mock_db()

    async def _override_db():
        yield db

    app.dependency_overrides[get_db] = _override_db
    try:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            payload = {
                "order_id": str(uuid.uuid4()),
                "amount_paise": 0,
                "idempotency_key": f"idem-{uuid.uuid4()}",
                "user_id": str(uuid.uuid4()),
            }

            missing = await client.post("/payments/charge", json=payload)
            assert missing.status_code == 403

            wrong = await client.post(
                "/payments/charge",
                json=payload,
                headers={"X-Internal-Secret": "wrong-secret"},
            )
            assert wrong.status_code == 403

            get_missing = await client.get(f"/payments/{uuid.uuid4()}")
            assert get_missing.status_code == 403

            valid = await client.post(
                "/payments/charge",
                json=payload,
                headers={"X-Internal-Secret": INTERNAL_SECRET},
            )
            assert valid.status_code == 200
            assert valid.json()["status"] == "FREE"
    finally:
        app.dependency_overrides.clear()


def test_verify_internal_secret_unit():
    verify_internal_secret(INTERNAL_SECRET)
    with pytest.raises(HTTPException) as exc_info:
        verify_internal_secret(None)
    assert exc_info.value.status_code == 403

    with pytest.raises(HTTPException) as exc_info:
        verify_internal_secret("not-the-secret")
    assert exc_info.value.status_code == 403


def test_cors_origins_never_returns_wildcard(monkeypatch):
    monkeypatch.delenv("ALLOWED_ORIGINS", raising=False)
    assert get_cors_origins() == ["http://localhost:3000", "http://localhost:8000"]

    monkeypatch.setenv("ALLOWED_ORIGINS", "*, https://flashgate.live , http://localhost:3000 ")
    assert get_cors_origins() == ["https://flashgate.live", "http://localhost:3000"]

    monkeypatch.setenv("ALLOWED_ORIGINS", "*")
    assert get_cors_origins() == ["http://localhost:3000", "http://localhost:8000"]


@pytest.mark.asyncio
async def test_demo_login_gated_and_seeds_showcase_event(fake_redis, monkeypatch):
    from catalog_service.main import app

    db = make_mock_db()
    created_objects = []

    def _add(obj):
        if getattr(obj, "id", None) is None and hasattr(obj, "id"):
            obj.id = uuid.uuid4()
        created_objects.append(obj)

    db.add.side_effect = _add
    db.scalar.return_value = None

    async def _override_db():
        yield db

    app.dependency_overrides[get_db] = _override_db
    try:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            monkeypatch.setenv("ENABLE_DEMO_MODE", "false")
            disabled = await client.post("/auth/demo-login", json={"role": "buyer"})
            assert disabled.status_code == 403

            monkeypatch.setenv("ENABLE_DEMO_MODE", "true")
            buyer_resp = await client.post("/auth/demo-login", json={"role": "buyer"})
            assert buyer_resp.status_code == 200
            assert "access_token" in buyer_resp.json()

            org_resp = await client.post("/auth/demo-login", json={"role": "organizer"})
            assert org_resp.status_code == 200
            assert "access_token" in org_resp.json()
            assert any(isinstance(obj, Organizer) for obj in created_objects)
            # Showcase event inventory should also be initialized in Redis
            assert any(k.startswith("inventory:") and v == "500" for k, v in fake_redis.kv.items())
    finally:
        app.dependency_overrides.clear()
