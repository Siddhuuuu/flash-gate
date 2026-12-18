# FlashGate

A high-concurrency flash-sale ticketing platform engineered to prevent oversells under burst demand. Buyers pass through a FIFO WebSocket waiting room and reserve inventory through a two-phase Redis Lua + PostgreSQL optimistic locking pipeline, while expired holds are automatically reclaimed and tracked in a live operations War Room.

---

## Core Architecture

```text
                       ┌────────────────────┐
                       │ Next.js 16 (PWA)   │  Storefront · Queue · Checkout · War Room
                       └─────────┬──────────┘
                                 │
                       ┌─────────▼──────────┐
                       │ Nginx Gateway :8000│  Single-origin routing · /payments/* blocked
                       └─────────┬──────────┘
             ┌─────────────┬─────┴──────┬─────────────┐
             │             │            │             │
      ┌──────▼─────┐ ┌─────▼──────┐ ┌───▼───────┐ ┌───▼────────┐
      │  Catalog   │ │ Admission  │ │ Inventory │ │   Order    │
      │   :8001    │ │ :8002 (WS) │ │   :8003   │ │   :8004    │
      └──────┬─────┘ └─────┬──────┘ └─────┬─────┘ └─────┬──────┘
             │             │              │             │ (X-Internal-Secret)
             │             │              │       ┌─────▼──────┐
             │             │              │       │  Payment   │  Internal-only Stripe
             │             │              │       │   :8005    │  execution (no public route)
             └──────┬──────┴───────┬──────┴───────┴─────┬──────┘
                    │              │                    │
             ┌──────▼──────────────▼────────────────────▼──────┐
             │   PostgreSQL 16   ·   Redis 7   ·   RabbitMQ    │
             └──────────────────────────┬──────────────────────┘
                                        │
                    ┌───────────────────┴───────────────────┐
             ┌──────▼──────────┐                   ┌────────▼────────┐
             │  Reaper Worker  │                   │ Notification    │
             │  Hold expiry &  │                   │ Worker (Resend  │
             │  drift check    │                   │ QR + DLQ)       │
             └─────────────────┘                   └─────────────────┘
```

FlashGate also includes a unified single-container cloud entrypoint ([`backend/cloud_gateway/`](backend/cloud_gateway/main.py) + [`render.yaml`](render.yaml)) that combines public routers, background loops, and in-process payment/notification execution for low-memory PaaS deployments without exposing `/payments/*`.

---

## Engineering Highlights

### 1. Two-Phase Zero-Oversell Reservation
Every ticket reservation must clear two atomic barriers in [`inventory_service`](backend/inventory_service/main.py):
- **Phase 1 — Redis Lua Check-and-Decrement**: `INVENTORY_HOLD_SCRIPT` checks `EXISTS hold:{user}:{event}`, verifies stock `> 0`, decrements `inventory:{event}`, and sets a TTL hold key (`SETEX`) in a single atomic Redis execution (returning `-2` to prevent duplicate decrements, with automatic script reload on `NOSCRIPT`).
- **Phase 2 — PostgreSQL Optimistic Locking**: Updates inventory cleanly with `WHERE version = X` alongside a partial unique index (`uq_orders_pending_user_event` on `(user_id, event_id) WHERE status = 'PENDING'`). If Postgres commit fails, the Redis hold is rolled back immediately.

### 2. Waiting Room & Anti-Starvation Admission
- **`admission_service`**: Enforces rate limits (`rate_limit:join:user:*`, `rate_limit:join:ip:*`), queues buyers in a Redis ZSET, and pushes live position updates over WebSocket (`/queue/{event_id}/ws`).
- **Signed Admission Gate**: `create_admission_token` mints a short-lived JWT scoped to `(sub, event_id, scope="admission")`. `inventory_service` verifies both the JWT signature/claims and active membership in Redis before creating a hold.
- **Zero Slot Starvation**: Active checkout slots track expiry timestamps in `active_exp:{event_id}` ZSET and are pruned automatically before computing capacity, as well as cleared on payment, cancellation, or expiration.

### 3. Security, Idempotency & Payment Isolation
- **Internal Service Isolation**: `payment_service` is never routed by Nginx or `cloud_gateway` and validates `X-Internal-Secret` via constant-time HMAC comparison (`verify_internal_secret`).
- **Idempotent Checkout**: Every order hold assigns an `idempotency_key` forwarded through Stripe `PaymentIntent` creation and charge confirmation (`POST /orders/{order_id}/pay`).
- **Auth Hardening**: Buyer and organizer credentials use `bcrypt` hashing (`passlib`), strict CORS allowlists (`ALLOWED_ORIGINS`), and environment-gated demo/telemetry endpoints (`ENABLE_DEMO_MODE`).

### 4. Automated Reaper & Live Ops War Room
- **`reaper_worker`**: Reclaims expired `PENDING` orders, restores inventory atomically to Postgres and Redis, updates `reaper:heartbeat`, and periodically reconciles Redis/Postgres drift.
- **Organizer Telemetry (`GET /org/events/{id}/telemetry`)**: Reports live Redis vs Postgres counts, parity status (`in_sync`), oversell checks, queue depth, active checkout slots, reclaimed holds, reaper heartbeat timestamp, and confirmed-only revenue (`CONFIRMED * price_paise`).
- **Built-In Stampede Simulator (`POST /org/events/{id}/simulate-stampede`)**: Exercises real queue -> Lua hold -> optimistic lock -> payment/expiration paths in real time when demo mode is enabled.

---

## Tech Stack

| Layer | Implementation |
| --- | --- |
| **Frontend** | Next.js `16.2.9`, React `19.2.4`, TypeScript, Tailwind CSS v4 (`Sora` + `Inter` + `JetBrains Mono`), Framer Motion, Recharts, Stripe Elements (`@stripe/react-stripe-js`) |
| **Backend APIs** | FastAPI `0.115.5`, Python `3.12`, async SQLAlchemy `2.0`, `asyncpg`, Alembic, PyJWT, `bcrypt`, Prometheus metrics |
| **Data & Messaging** | PostgreSQL `16`, Redis `7` (`redis[hiredis]` + Lua scripts), RabbitMQ `3.13` (`aio-pika` + dead-letter exchange/queue) |
| **Notifications & Payments** | Stripe `PaymentIntent` API (with local demo fallback when unconfigured), Resend API + QR PNG generation (`qrcode` / `Pillow`) |
| **Gateway & Infrastructure** | Nginx `1.27` reverse proxy, Docker Compose, Terraform (`infra/`), GitHub Actions multi-arch CI/CD, `k6` load tests, `pytest` |

---

## Local Quickstart (Docker Compose)

1. Copy the environment template and fill in values (never commit `.env`):
   ```bash
   cp .env.example .env
   ```
2. Build and start the stack (the one-shot `migrator` container applies Alembic migrations automatically before services start):
   ```bash
   make up
   ```
3. Access the application:
   - **Single-Origin App + API Gateway (Nginx)**: `http://localhost:8000`
   - **Frontend Dev Server**: `http://localhost:3000`
   - **RabbitMQ Management**: `http://localhost:15672` (`guest` / `guest`)

> **1-Click Demo Mode**: With `ENABLE_DEMO_MODE=true` (enabled in local dev and demo deployments), buyers and organizers can sign in with 1 click (`POST /auth/demo-login`), launch live events, trigger the Stampede Simulator from the Organizer War Room, and walk through Checkout + the 3D Ticket Pass.

---

## Verification & Load Testing

```bash
# Backend unit & concurrency tests (23 tests covering auth, Lua scripts, admission gate, reaper, cloud gateway)
make test-backend

# Frontend type-check, lint, and production build
make lint-frontend
make frontend-build

# Automated live stack smoke test (Windows PowerShell or Bash)
powershell -ExecutionPolicy Bypass -File scripts/smoke-test.ps1
# or: bash scripts/smoke-test.sh

# k6 burst stampede gate + Redis/Postgres zero-oversell audit
make seed-load-test
make load-test
make verify-oversell
```

---

## Cloud Deployment (Free Tier Ready)

FlashGate ships with [`render.yaml`](render.yaml) and [`backend/Dockerfile.render`](backend/Dockerfile.render) for unified single-container deployment on **Render** backed by **Neon** (Postgres TLS via `normalize_database_url`), **Upstash** (`rediss://` Redis TLS with idle-backoff polling), optional **CloudAMQP** (`amqps://`, or in-process notification dispatch), and **Vercel** for the Next.js frontend (`frontend/`). See [`.env.example`](.env.example) for required variable names.

---

## Repository Structure

```text
flashgate/
├── backend/
│   ├── catalog_service/      # Auth, event CRUD, discovery, telemetry & stampede simulator
│   ├── admission_service/    # FIFO waiting room, WebSocket push, active_exp slot admitter
│   ├── inventory_service/    # Two-phase Redis Lua + Postgres optimistic-lock holds
│   ├── order_service/        # PaymentIntent creation, idempotent confirmation & cancellation
│   ├── payment_service/      # Internal-only Stripe charge execution
│   ├── notification_worker/  # RabbitMQ consumer + QR confirmation emails via Resend
│   ├── reaper_worker/        # Hold expiration reclamation & Redis/Postgres reconciliation
│   ├── cloud_gateway/        # Single-process Render entrypoint combining public services
│   ├── shared/               # Database URL normalizer, Redis Lua scripts, MQ, auth, models
│   ├── alembic/              # Schema migrations (001_initial, 002_security_and_constraints)
│   └── tests/                # Pytest suite (23 tests)
├── frontend/                 # Next.js 16 App Router PWA (DICE + Swiss design system)
├── nginx/                    # Reverse proxy blocking /payments/* and handling WS upgrades
├── k6/                       # Burst concurrency test + Redis/Postgres parity verification
├── infra/                    # Terraform configuration for Oracle Cloud ARM64 VM
├── scripts/                  # Live end-to-end smoke test scripts (ps1 / sh)
├── render.yaml               # Render free-tier Blueprint for cloud_gateway
├── docker-compose.yml        # Local microservices stack
└── docker-compose.prod.yml   # Hardened multi-container production compose
```
