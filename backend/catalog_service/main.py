"""
Catalog Service — FastAPI
Handles: organizer/buyer auth, demo login, event CRUD, public event discovery,
live organizer telemetry, and demo stampede simulation.
Routes: /auth/*, /org/auth/*, /org/events/*, /events/*, /e/{slug}
"""
import asyncio
import csv
import io
import json
import os
import random
import re
import sys
import uuid
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from fastapi import FastAPI, HTTPException, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, EmailStr, field_validator
from sqlalchemy import select, func, update
from sqlalchemy.ext.asyncio import AsyncSession
from prometheus_client import make_asgi_app

from shared.database import get_db, AsyncSessionLocal
from shared.models import Organizer, Event, Inventory, User, Order, Payment
from shared.auth import (
    hash_password,
    verify_password,
    create_access_token,
    create_refresh_token,
    decode_token,
    get_current_organizer,
    get_current_buyer,
    get_cors_origins,
)
from shared.redis_client import (
    get_redis,
    init_inventory,
    get_inventory_count_or_none,
    queue_depth,
    queue_join,
    queue_admit_front,
    remove_queued_event,
    attempt_hold,
    release_hold,
    clear_hold_marker,
    active_count,
    prune_expired_active,
    remove_active_user,
)
from shared.utils import parse_uuid, mark_hold_activity

app = FastAPI(title="FlashGate Catalog Service", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

metrics_app = make_asgi_app()
app.mount("/metrics", metrics_app)

_background_tasks: set[asyncio.Task] = set()


# ─── Pydantic Schemas ─────────────────────────────────────────────────────────

class OrgRegister(BaseModel):
    email: EmailStr
    password: str
    name: str


class OrgLogin(BaseModel):
    email: EmailStr
    password: str


class BuyerRegister(BaseModel):
    email: EmailStr
    name: Optional[str] = None
    password: str


class BuyerLogin(BaseModel):
    email: EmailStr
    password: str


class DemoLoginRequest(BaseModel):
    role: Literal["buyer", "organizer"]


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class EventCreate(BaseModel):
    name: str
    slug: Optional[str] = None
    venue: Optional[str] = None
    description: Optional[str] = None
    banner_url: Optional[str] = None
    starts_at: Optional[datetime] = None
    total_inventory: int
    price_paise: int = 0

    @field_validator("total_inventory")
    @classmethod
    def validate_inventory(cls, v: int) -> int:
        if v <= 0:
            raise ValueError("Inventory must be positive")
        return v


class EventUpdate(BaseModel):
    name: Optional[str] = None
    venue: Optional[str] = None
    description: Optional[str] = None
    starts_at: Optional[datetime] = None
    price_paise: Optional[int] = None


class RefreshRequest(BaseModel):
    refresh_token: str


class SimulateStampedeRequest(BaseModel):
    virtual_users: int = 80
    abandon_rate: float = 0.25

    @field_validator("virtual_users")
    @classmethod
    def validate_virtual_users(cls, v: int) -> int:
        if v < 10 or v > 150:
            raise ValueError("virtual_users must be between 10 and 150")
        return v

    @field_validator("abandon_rate")
    @classmethod
    def validate_abandon_rate(cls, v: float) -> float:
        if v < 0.0 or v > 0.8:
            raise ValueError("abandon_rate must be between 0.0 and 0.8")
        return v


def _demo_mode_enabled() -> bool:
    return os.getenv("ENABLE_DEMO_MODE", "false").strip().lower() == "true"


def slugify(name: str) -> str:
    """Convert event name to URL slug."""
    slug = name.lower().strip()
    slug = re.sub(r"[^\w\s-]", "", slug)
    slug = re.sub(r"[\s_]+", "-", slug)
    slug = re.sub(r"-+", "-", slug)
    return slug[:60]


async def invalidate_event_cache(slug: str) -> None:
    try:
        r = await get_redis()
        await r.delete(f"event:cache:{slug}")
    except Exception:
        pass


async def resolve_available_count(event_id: str, db: AsyncSession) -> int:
    """Read inventory from Redis, falling back to Postgres and re-seeding if missing."""
    inv_count = await get_inventory_count_or_none(event_id)
    if inv_count is not None:
        return inv_count
    inv = await db.get(Inventory, parse_uuid(event_id, "event_id"))
    if inv is not None:
        await init_inventory(event_id, inv.available_count)
        return inv.available_count
    return 0


def event_to_dict(event: Event, inventory_count: int | None = None, queue_size: int | None = None) -> dict:
    return {
        "id": str(event.id),
        "name": event.name,
        "slug": event.slug,
        "venue": event.venue,
        "description": event.description,
        "banner_url": event.banner_url,
        "starts_at": event.starts_at.isoformat() if event.starts_at else None,
        "total_inventory": event.total_inventory,
        "price_paise": event.price_paise,
        "status": event.status,
        "created_at": event.created_at.isoformat() if event.created_at else None,
        "organizer_id": str(event.organizer_id),
        "available_count": inventory_count,
        "queue_depth": queue_size,
    }


# ─── Organizer Auth ───────────────────────────────────────────────────────────

@app.post("/org/auth/register", response_model=TokenResponse, status_code=201)
async def org_register(body: OrgRegister, db: AsyncSession = Depends(get_db)):
    existing = await db.scalar(select(Organizer).where(Organizer.email == body.email))
    if existing:
        raise HTTPException(status_code=409, detail="Email already registered")
    organizer = Organizer(
        email=body.email,
        password=hash_password(body.password),
        name=body.name,
    )
    db.add(organizer)
    await db.flush()
    org_id = str(organizer.id)
    return TokenResponse(
        access_token=create_access_token(org_id, "organizer"),
        refresh_token=create_refresh_token(org_id, "organizer"),
    )


@app.post("/org/auth/login", response_model=TokenResponse)
async def org_login(body: OrgLogin, db: AsyncSession = Depends(get_db)):
    org = await db.scalar(select(Organizer).where(Organizer.email == body.email))
    if not org or not verify_password(body.password, org.password):
        raise HTTPException(status_code=401, detail="Invalid credentials")
    org_id = str(org.id)
    return TokenResponse(
        access_token=create_access_token(org_id, "organizer"),
        refresh_token=create_refresh_token(org_id, "organizer"),
    )


@app.post("/org/auth/refresh", response_model=TokenResponse)
async def org_refresh(body: RefreshRequest):
    payload = decode_token(body.refresh_token)
    if payload.get("role") != "organizer":
        raise HTTPException(status_code=403, detail="Organizer token required")
    org_id = payload["sub"]
    return TokenResponse(
        access_token=create_access_token(org_id, "organizer"),
        refresh_token=create_refresh_token(org_id, "organizer"),
    )


@app.get("/org/me")
async def org_me(
    org_id: str = Depends(get_current_organizer),
    db: AsyncSession = Depends(get_db),
):
    org = await db.get(Organizer, parse_uuid(org_id, "organizer_id"))
    if not org:
        raise HTTPException(status_code=404, detail="Organizer not found")
    return {"id": str(org.id), "email": org.email, "name": org.name}


# ─── Buyer Auth ───────────────────────────────────────────────────────────────

@app.post("/auth/register", response_model=TokenResponse, status_code=201)
async def buyer_register(body: BuyerRegister, db: AsyncSession = Depends(get_db)):
    existing = await db.scalar(select(User).where(User.email == body.email))
    if existing:
        raise HTTPException(status_code=409, detail="Email already registered")
    user = User(
        email=body.email,
        name=body.name,
        password_hash=hash_password(body.password),
    )
    db.add(user)
    await db.flush()
    user_id = str(user.id)
    return TokenResponse(
        access_token=create_access_token(user_id, "buyer"),
        refresh_token=create_refresh_token(user_id, "buyer"),
    )


@app.post("/auth/login", response_model=TokenResponse)
async def buyer_login(body: BuyerLogin, db: AsyncSession = Depends(get_db)):
    user = await db.scalar(select(User).where(User.email == body.email))
    if not user or not user.password_hash or not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid credentials")
    user_id = str(user.id)
    return TokenResponse(
        access_token=create_access_token(user_id, "buyer"),
        refresh_token=create_refresh_token(user_id, "buyer"),
    )


@app.post("/auth/demo-login", response_model=TokenResponse)
async def demo_login(body: DemoLoginRequest, db: AsyncSession = Depends(get_db)):
    """1-click demo authentication gated by ENABLE_DEMO_MODE=true."""
    if not _demo_mode_enabled():
        raise HTTPException(status_code=403, detail="Demo mode is disabled")

    if body.role == "buyer":
        demo_email = "demo.buyer@flashgate.dev"
        user = await db.scalar(select(User).where(User.email == demo_email))
        if not user:
            user = User(
                email=demo_email,
                name="Demo Buyer",
                password_hash=hash_password("demo-buyer-flashgate"),
            )
            db.add(user)
            await db.flush()
        uid = str(user.id)
        return TokenResponse(
            access_token=create_access_token(uid, "buyer"),
            refresh_token=create_refresh_token(uid, "buyer"),
        )

    demo_org_email = "demo.org@flashgate.dev"
    org = await db.scalar(select(Organizer).where(Organizer.email == demo_org_email))
    if not org:
        org = Organizer(
            email=demo_org_email,
            password=hash_password("demo-org-flashgate"),
            name="FlashGate Demo Studio",
        )
        db.add(org)
        await db.flush()

    live_event = await db.scalar(
        select(Event).where(Event.organizer_id == org.id, Event.status == "live")
    )
    if live_event and not live_event.banner_url:
        live_event.banner_url = "/posters/warehouse-night.svg"
        await db.flush()
        await invalidate_event_cache(live_event.slug)

    if not live_event:
        base_slug = "neon-horizon-live"
        slug = base_slug
        suffix = 1
        while await db.scalar(select(Event).where(Event.slug == slug)):
            slug = f"{base_slug}-{suffix}"
            suffix += 1

        showcase_event = Event(
            organizer_id=org.id,
            name="Neon Horizon — Warehouse Drop",
            slug=slug,
            venue="NSCI Dome, Mumbai",
            description="High-concurrency flagship flash drop protected by Redis Lua + Postgres optimistic locking.",
            banner_url="/posters/warehouse-night.svg",
            starts_at=datetime.now(timezone.utc) + timedelta(days=7),
            total_inventory=500,
            price_paise=49900,
            status="live",
        )
        db.add(showcase_event)
        await db.flush()

        inv = Inventory(
            event_id=showcase_event.id,
            available_count=500,
            version=0,
        )
        db.add(inv)
        await db.flush()
        await init_inventory(str(showcase_event.id), 500)
        await invalidate_event_cache(showcase_event.slug)

    oid = str(org.id)
    return TokenResponse(
        access_token=create_access_token(oid, "organizer"),
        refresh_token=create_refresh_token(oid, "organizer"),
    )


@app.post("/auth/refresh", response_model=TokenResponse)
async def buyer_refresh(body: RefreshRequest):
    payload = decode_token(body.refresh_token)
    if payload.get("role") != "buyer":
        raise HTTPException(status_code=403, detail="Buyer token required")
    return TokenResponse(
        access_token=create_access_token(payload["sub"], "buyer"),
        refresh_token=create_refresh_token(payload["sub"], "buyer"),
    )


@app.get("/auth/me")
async def buyer_me(
    user_id: str = Depends(get_current_buyer),
    db: AsyncSession = Depends(get_db),
):
    user = await db.get(User, parse_uuid(user_id, "user_id"))
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return {"id": str(user.id), "email": user.email, "name": user.name}


# ─── Organizer Event Management ───────────────────────────────────────────────

@app.get("/org/events")
async def list_org_events(
    org_id: str = Depends(get_current_organizer),
    db: AsyncSession = Depends(get_db),
):
    org_uuid = parse_uuid(org_id, "organizer_id")
    result = await db.execute(
        select(Event).where(Event.organizer_id == org_uuid).order_by(Event.created_at.desc())
    )
    events = result.scalars().all()
    out = []
    for e in events:
        inv_count = await resolve_available_count(str(e.id), db)
        q_size = await queue_depth(str(e.id))
        out.append(event_to_dict(e, inv_count, q_size))
    return out


@app.post("/org/events", status_code=201)
async def create_event(
    body: EventCreate,
    org_id: str = Depends(get_current_organizer),
    db: AsyncSession = Depends(get_db),
):
    org_uuid = parse_uuid(org_id, "organizer_id")
    base_slug = body.slug or slugify(body.name)
    slug = base_slug
    suffix = 1
    while await db.scalar(select(Event).where(Event.slug == slug)):
        slug = f"{base_slug}-{suffix}"
        suffix += 1

    event = Event(
        organizer_id=org_uuid,
        name=body.name,
        slug=slug,
        venue=body.venue,
        description=body.description,
        banner_url=body.banner_url,
        starts_at=body.starts_at,
        total_inventory=body.total_inventory,
        price_paise=body.price_paise,
        status="draft",
    )
    db.add(event)
    await db.flush()

    inventory = Inventory(event_id=event.id, available_count=body.total_inventory)
    db.add(inventory)
    await db.flush()

    await init_inventory(str(event.id), body.total_inventory)
    return event_to_dict(event, body.total_inventory, 0)


@app.get("/org/events/{event_id}")
async def get_org_event(
    event_id: str,
    org_id: str = Depends(get_current_organizer),
    db: AsyncSession = Depends(get_db),
):
    event_uuid = parse_uuid(event_id, "event_id")
    canonical_event_id = str(event_uuid)
    event = await db.get(Event, event_uuid)
    if not event or str(event.organizer_id) != org_id:
        raise HTTPException(status_code=404, detail="Event not found")
    inv_count = await resolve_available_count(canonical_event_id, db)
    q_size = await queue_depth(canonical_event_id)

    sold_count = await db.scalar(
        select(func.count(Order.id)).where(
            Order.event_id == event_uuid,
            Order.status == "CONFIRMED",
        )
    )
    return {
        **event_to_dict(event, inv_count, q_size),
        "sold_count": sold_count or 0,
        "organizer": {
            "id": str(event.organizer_id),
        },
    }


@app.get("/org/events/{event_id}/telemetry")
async def get_event_telemetry(
    event_id: str,
    org_id: str = Depends(get_current_organizer),
    db: AsyncSession = Depends(get_db),
):
    """Real-time organizer telemetry backed strictly by Postgres + Redis state."""
    event_uuid = parse_uuid(event_id, "event_id")
    canonical_event_id = str(event_uuid)

    event = await db.get(Event, event_uuid)
    if not event or str(event.organizer_id) != org_id:
        raise HTTPException(status_code=404, detail="Event not found")

    inv = await db.get(Inventory, event_uuid)
    postgres_available = int(inv.available_count) if inv is not None else 0

    raw_redis = await get_inventory_count_or_none(canonical_event_id)
    if raw_redis is None:
        if inv is not None:
            await init_inventory(canonical_event_id, postgres_available)
        redis_available = postgres_available
    else:
        redis_available = int(raw_redis)

    status_rows = (
        await db.execute(
            select(Order.status, func.count(Order.id))
            .where(Order.event_id == event_uuid)
            .group_by(Order.status)
        )
    ).all()
    counts = {row_status: int(cnt) for row_status, cnt in status_rows}

    confirmed_count = counts.get("CONFIRMED", 0)
    pending_holds_count = counts.get("PENDING", 0)
    expired_reclaimed_count = counts.get("EXPIRED", 0)
    cancelled_count = counts.get("CANCELLED", 0)

    await prune_expired_active(canonical_event_id)
    q_depth = await queue_depth(canonical_event_id)
    active_slots = await active_count(canonical_event_id)

    over_committed = max(0, confirmed_count + pending_holds_count - event.total_inventory)
    negative_pool = max(0, -redis_available, -postgres_available)
    oversell = max(over_committed, negative_pool)

    revenue_paise = confirmed_count * event.price_paise

    r = await get_redis()
    reaper_last_run_iso = await r.get("reaper:heartbeat")

    return {
        "event_id": canonical_event_id,
        "total_inventory": event.total_inventory,
        "redis_available": redis_available,
        "postgres_available": postgres_available,
        "in_sync": redis_available == postgres_available,
        "confirmed_count": confirmed_count,
        "pending_holds_count": pending_holds_count,
        "expired_reclaimed_count": expired_reclaimed_count,
        "cancelled_count": cancelled_count,
        "queue_depth": q_depth,
        "active_checkout_slots": active_slots,
        "oversell_count": oversell,
        "revenue_paise": revenue_paise,
        "reaper_last_run_iso": reaper_last_run_iso,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


async def _simulate_single_buyer(
    simulation_id: str,
    event_id: str,
    event_uuid: uuid.UUID,
    user_id: str,
    price_paise: int,
    should_abandon: bool,
) -> None:
    """Push one synthetic buyer through atomic Redis hold + Postgres optimistic lock."""
    hold_res = await attempt_hold(event_id, user_id, ttl_seconds=15)
    if hold_res != 1:
        await remove_active_user(event_id, user_id)
        return

    user_uuid = uuid.UUID(user_id)
    now = datetime.now(timezone.utc)
    try:
        async with AsyncSessionLocal() as db:
            new_count: int | None = None
            for _ in range(4):
                inv = await db.get(Inventory, event_uuid)
                if not inv or inv.available_count <= 0:
                    await release_hold(event_id, user_id)
                    await remove_active_user(event_id, user_id)
                    return

                current_version = inv.version
                res_pg = await db.execute(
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
                new_count = res_pg.scalar()
                if new_count is not None:
                    break
                await db.rollback()

            if new_count is None:
                await release_hold(event_id, user_id)
                await remove_active_user(event_id, user_id)
                return

            order_status = "PENDING" if should_abandon else "CONFIRMED"
            order = Order(
                user_id=user_uuid,
                event_id=event_uuid,
                status=order_status,
                idempotency_key=f"sim-{simulation_id}-{user_id}",
                confirmed_at=None if should_abandon else now,
                expires_at=now + timedelta(seconds=15),
            )
            db.add(order)
            await db.flush()

            if not should_abandon:
                payment = Payment(
                    order_id=order.id,
                    stripe_payment_intent_id=None if price_paise == 0 else f"sim_pi_{uuid.uuid4().hex[:14]}",
                    status="FREE" if price_paise == 0 else "succeeded",
                    idempotency_key=f"sim-pay-{simulation_id}-{user_id}",
                    amount_paise=price_paise,
                )
                db.add(payment)

            if new_count == 0:
                ev = await db.get(Event, event_uuid)
                if ev and ev.status == "live":
                    ev.status = "sold_out"

            await db.commit()

        if not should_abandon:
            await clear_hold_marker(event_id, user_id)
            await remove_active_user(event_id, user_id)
    except Exception:
        await release_hold(event_id, user_id)
        await remove_active_user(event_id, user_id)


async def _run_stampede_simulation(
    simulation_id: str,
    event_id: str,
    virtual_users: int,
    abandon_rate: float,
) -> None:
    """Asynchronous stampede wave exercising queue -> Lua hold -> optimistic lock."""
    mark_hold_activity(180)
    event_uuid = uuid.UUID(event_id)
    sim_short = simulation_id.split("-")[0]

    try:
        async with AsyncSessionLocal() as db:
            event = await db.get(Event, event_uuid)
            if not event:
                return
            price_paise = event.price_paise
            event_slug = event.slug

            synthetic_users: list[str] = []
            for idx in range(virtual_users):
                uid = uuid.uuid4()
                db.add(
                    User(
                        id=uid,
                        email=f"demo-sim-{sim_short}-{idx}@flashgate.dev",
                        name=f"Sim Buyer #{idx + 1}",
                    )
                )
                synthetic_users.append(str(uid))
            await db.commit()

        abandon_count = round(virtual_users * abandon_rate)
        abandon_flags = [True] * abandon_count + [False] * (virtual_users - abandon_count)
        random.shuffle(abandon_flags)
        abandon_map = dict(zip(synthetic_users, abandon_flags))

        base_ms = datetime.now(timezone.utc).timestamp() * 1000
        for idx, uid in enumerate(synthetic_users):
            await queue_join(event_id, uid, base_ms + idx)

        await asyncio.sleep(0.35)

        batch_size = min(25, max(10, virtual_users // 4))
        while True:
            admitted = await queue_admit_front(event_id, batch_size, active_ttl_seconds=20)
            if not admitted:
                break

            await asyncio.gather(
                *[
                    _simulate_single_buyer(
                        simulation_id=simulation_id,
                        event_id=event_id,
                        event_uuid=event_uuid,
                        user_id=uid,
                        price_paise=price_paise,
                        should_abandon=abandon_map.get(uid, False),
                    )
                    for uid in admitted
                ]
            )
            await asyncio.sleep(0.35)

        if await queue_depth(event_id) == 0:
            await remove_queued_event(event_id)
        await invalidate_event_cache(event_slug)
    except Exception as e:
        print(f"Stampede simulation {simulation_id} error: {e}")


@app.post("/org/events/{event_id}/simulate-stampede", status_code=202)
async def simulate_stampede(
    event_id: str,
    body: SimulateStampedeRequest,
    org_id: str = Depends(get_current_organizer),
    db: AsyncSession = Depends(get_db),
):
    """Launch an async simulated flash-sale stampede for live War Room telemetry."""
    if not _demo_mode_enabled():
        raise HTTPException(status_code=403, detail="Demo mode is disabled")

    event_uuid = parse_uuid(event_id, "event_id")
    canonical_event_id = str(event_uuid)

    event = await db.get(Event, event_uuid)
    if not event or str(event.organizer_id) != org_id:
        raise HTTPException(status_code=404, detail="Event not found")
    if event.status not in ("live", "sold_out"):
        raise HTTPException(status_code=409, detail="Event must be live to simulate stampede")

    simulation_id = str(uuid.uuid4())
    task = asyncio.create_task(
        _run_stampede_simulation(
            simulation_id=simulation_id,
            event_id=canonical_event_id,
            virtual_users=body.virtual_users,
            abandon_rate=body.abandon_rate,
        )
    )
    _background_tasks.add(task)
    task.add_done_callback(_background_tasks.discard)

    return {
        "simulation_id": simulation_id,
        "started": True,
        "virtual_users": body.virtual_users,
    }


@app.patch("/org/events/{event_id}")
async def update_event(
    event_id: str,
    body: EventUpdate,
    org_id: str = Depends(get_current_organizer),
    db: AsyncSession = Depends(get_db),
):
    event_uuid = parse_uuid(event_id, "event_id")
    event = await db.get(Event, event_uuid)
    if not event or str(event.organizer_id) != org_id:
        raise HTTPException(status_code=404, detail="Event not found")
    if event.status == "live":
        raise HTTPException(status_code=400, detail="Cannot edit a live event")
    for field, value in body.model_dump(exclude_none=True).items():
        setattr(event, field, value)
    await invalidate_event_cache(event.slug)
    return event_to_dict(event)


@app.post("/org/events/{event_id}/publish")
async def publish_event(
    event_id: str,
    org_id: str = Depends(get_current_organizer),
    db: AsyncSession = Depends(get_db),
):
    event_uuid = parse_uuid(event_id, "event_id")
    canonical_event_id = str(event_uuid)
    event = await db.get(Event, event_uuid)
    if not event or str(event.organizer_id) != org_id:
        raise HTTPException(status_code=404, detail="Event not found")
    if event.status not in ("draft", "paused"):
        raise HTTPException(status_code=400, detail=f"Cannot publish event in status: {event.status}")
    event.status = "live"
    inv = await db.get(Inventory, event_uuid)
    if inv is not None:
        await init_inventory(canonical_event_id, inv.available_count)
    await invalidate_event_cache(event.slug)
    return {"status": "live", "event_id": canonical_event_id}


@app.post("/org/events/{event_id}/pause")
async def pause_event(
    event_id: str,
    org_id: str = Depends(get_current_organizer),
    db: AsyncSession = Depends(get_db),
):
    event_uuid = parse_uuid(event_id, "event_id")
    event = await db.get(Event, event_uuid)
    if not event or str(event.organizer_id) != org_id:
        raise HTTPException(status_code=404, detail="Event not found")
    event.status = "paused"
    await invalidate_event_cache(event.slug)
    return {"status": "paused"}


@app.post("/org/events/{event_id}/resume")
async def resume_event(
    event_id: str,
    org_id: str = Depends(get_current_organizer),
    db: AsyncSession = Depends(get_db),
):
    event_uuid = parse_uuid(event_id, "event_id")
    event = await db.get(Event, event_uuid)
    if not event or str(event.organizer_id) != org_id:
        raise HTTPException(status_code=404, detail="Event not found")
    event.status = "live"
    await invalidate_event_cache(event.slug)
    return {"status": "live"}


@app.get("/org/events/{event_id}/buyers")
async def export_buyers_csv(
    event_id: str,
    org_id: str = Depends(get_current_organizer),
    db: AsyncSession = Depends(get_db),
):
    """Export confirmed buyer list as CSV download."""
    event_uuid = parse_uuid(event_id, "event_id")
    event = await db.get(Event, event_uuid)
    if not event or str(event.organizer_id) != org_id:
        raise HTTPException(status_code=404, detail="Event not found")

    result = await db.execute(
        select(Order, User).join(User, Order.user_id == User.id).where(
            Order.event_id == event_uuid,
            Order.status == "CONFIRMED",
        ).order_by(Order.confirmed_at.asc())
    )
    rows = result.all()

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["Order ID", "Name", "Email", "Confirmed At"])
    for order, user in rows:
        writer.writerow([
            f"FG-{str(order.id)[:8].upper()}",
            user.name or "",
            user.email,
            order.confirmed_at.isoformat() if order.confirmed_at else "",
        ])

    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="buyers-{event.slug}.csv"'},
    )


# ─── Public Event Discovery ───────────────────────────────────────────────────

@app.get("/events")
async def list_public_events(db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(Event, Organizer.name)
        .join(Organizer, Event.organizer_id == Organizer.id)
        .where(Event.status.in_(["live", "sold_out"]))
        .order_by(Event.starts_at.asc())
        .limit(50)
    )
    rows = result.all()
    out = []
    for e, org_name in rows:
        inv_count = await resolve_available_count(str(e.id), db)
        q_size = await queue_depth(str(e.id))
        d = event_to_dict(e, inv_count, q_size)
        d["organizer_name"] = org_name or "Unknown"
        out.append(d)
    return out


@app.get("/e/{slug}")
async def get_event_by_slug(slug: str, db: AsyncSession = Depends(get_db)):
    """Public event detail — cached in Redis, TTL 30s."""
    r = await get_redis()
    cache_key = f"event:cache:{slug}"
    cached = await r.get(cache_key)
    if cached:
        return json.loads(cached)

    event = await db.scalar(select(Event).where(Event.slug == slug))
    if not event:
        raise HTTPException(status_code=404, detail="Event not found")

    inv_count = await resolve_available_count(str(event.id), db)
    q_size = await queue_depth(str(event.id))
    org = await db.get(Organizer, event.organizer_id)

    sold_count = await db.scalar(
        select(func.count(Order.id)).where(
            Order.event_id == event.id,
            Order.status == "CONFIRMED",
        )
    )

    data = {
        **event_to_dict(event, inv_count, q_size),
        "organizer_name": org.name if org else "Unknown",
        "sold_count": sold_count or 0,
    }

    await r.setex(cache_key, 30, json.dumps(data, default=str))
    return data


@app.get("/slug/check")
async def check_slug(slug: str, db: AsyncSession = Depends(get_db)):
    exists = await db.scalar(select(Event).where(Event.slug == slug))
    return {"available": exists is None, "slug": slug}


# ─── Health ───────────────────────────────────────────────────────────────────

@app.get("/health")
async def health():
    return {"status": "ok", "service": "catalog"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8001, log_level="info")
