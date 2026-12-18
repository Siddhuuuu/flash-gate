# FlashGate

A self-serve flash sale platform. Any organizer creates an event in under 2 minutes; buyers join a fair, FIFO virtual waiting room; inventory is reserved through an atomic two-phase Redis + Postgres mechanism that guarantees **zero oversells**, even under 10,000 concurrent buyers competing for a few hundred tickets.

```
flashgate.live/e/eras-tour-mumbai
```

## Why this exists

Most flash-sale demos fall over the moment two people click "buy" on the same ticket at the same millisecond. FlashGate is built around one non-negotiable guarantee, proven by a load test before anything else in the roadmap ships: **the oversell counter stays at zero, always.**

## Architecture

```
                         ┌─────────────┐
                         │   Next.js   │  Buyer storefront + Organizer console
                         │  (frontend) │  Cal Sans/Sora display, JetBrains Mono numerics
                         └──────┬──────┘
                                │
                         ┌──────▼──────┐
                         │    Nginx    │  API gateway / reverse proxy
                         └──────┬──────┘
              ┌─────────┬───────┼───────┬──────────┐
              │         │       │       │          │
        ┌─────▼───┐ ┌───▼───┐ ┌▼────┐ ┌▼─────┐ ┌───▼────┐
        │ Catalog │ │Admiss-│ │Inven│ │Order │ │Payment │
        │ Service │ │ion Svc│ │-tory│ │ Svc  │ │  Svc   │
        └────┬────┘ └───┬───┘ └──┬──┘ └──┬───┘ └───┬────┘
             │          │        │       │         │
        ┌────▼──────────▼────────▼───────▼─────────▼────┐
        │      Postgres  ·  Redis  ·  RabbitMQ            │
        └──────────────────────┬───────────────────────────┘
                                │
                  ┌─────────────▼─────────────┐
                  │  Notification Worker        │  QR email via Resend
                  │  Reaper Worker               │  Hold expiry, every 30s
                  └───────────────────────────────┘
```

**Nine services, one `docker compose up`.**

### The hard part: zero-oversell reservation

Every ticket purchase passes through two atomic gates before an order is created:

1. **Redis Lua script** — `GET` + `DECR` + `SETEX` execute as one uninterruptible command. No race window between checking inventory and decrementing it, even with 10k simultaneous requests.
2. **Postgres optimistic lock** — a version-guarded `UPDATE ... WHERE version = X` confirms the reservation durably. If the version moved underneath us, the whole hold rolls back and the Redis unit is returned to the pool.

A **reaper worker** runs every 30 seconds, finds `PENDING` orders past their 10-minute hold expiry, and returns inventory to both Redis and Postgres automatically — no human intervention, no stuck inventory.

## Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 15, TypeScript, Tailwind, Framer Motion |
| API services | FastAPI (Python 3.12), async SQLAlchemy |
| Data | PostgreSQL 16 (Row Level Security for multi-tenancy), Redis 7 |
| Messaging | RabbitMQ (order confirmation → notification pipeline, dead-letter queue) |
| Email | Resend API (QR-coded confirmations, free tier 3k/month) |
| Infra | Terraform → Oracle Cloud Always Free ARM VM (4 OCPU / 24GB, permanent) |
| CI/CD | GitHub Actions — test → concurrency gate → build → deploy |
| Load testing | k6 — 10k VU stampede simulation |

## Quickstart

```bash
cp .env.example .env        # fill in JWT_SECRET, RESEND_API_KEY, STRIPE_SECRET_KEY
make up                     # docker compose up -d --build, all 9 services
make migrate                # run Alembic migrations
```

Frontend: http://localhost:3000
API gateway: http://localhost:8000
RabbitMQ management: http://localhost:15672 (guest/guest)

## Proving zero oversells

```bash
make seed-load-test         # creates a 500-ticket event
make load-test               # 10,000 VU stampede via k6
make verify-oversell         # asserts Redis == Postgres == (total - sold), oversell_count == 0
```

This is the **Week 3 gate** in the build plan below — it runs before any UI polish, before payments, before anything else. If it fails, nothing proceeds.

## 11-week build plan

| Week | Focus |
|---|---|
| 1 | Data model, Postgres schema, Alembic migrations, RLS policies |
| 2 | Redis Lua atomic reservation + Postgres optimistic lock |
| **3** | **Concurrency test — k6 10k VU stampede. Non-negotiable gate.** |
| 4 | Catalog service: organizer auth, event CRUD, slug generation |
| 5 | Admission service: WebSocket queue, FIFO virtual waiting room |
| 6 | Order + Payment services: Stripe test mode, idempotency keys |
| 7 | Notification worker: Resend QR emails, RabbitMQ DLQ |
| 8 | Reaper worker: hold expiry, drift reconciliation |
| 9 | Frontend: buyer storefront, waiting room, checkout |
| 10 | Frontend: organizer console, live ops dashboard |
| 11 | Terraform + GitHub Actions, Oracle Cloud deploy, final load test |

## Repository layout

```
flashgate/
├── frontend/              Next.js app (buyer + organizer UI)
├── backend/
│   ├── shared/             Models, auth, Redis client, MQ client, metrics
│   ├── catalog_service/    Event CRUD, organizer + buyer auth
│   ├── admission_service/  WebSocket queue, admitter loop
│   ├── inventory_service/  Two-phase atomic reservation
│   ├── order_service/      Purchase orchestration
│   ├── payment_service/    Stripe test mode
│   ├── notification_worker/ QR email via Resend
│   ├── reaper_worker/      Hold expiry + reconciliation
│   └── alembic/             Database migrations
├── infra/                  Terraform — Oracle Cloud Always Free
├── k6/                     Load tests + verification scripts
├── nginx/                  API gateway config
├── .github/workflows/      CI/CD pipeline
└── docker-compose.yml       9-service stack
```
