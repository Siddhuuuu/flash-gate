# FlashGate — Complete Setup & Testing Guide

This walks through everything from zero: installing tools, running the app, and proving the zero-oversell guarantee. Every command is copy-pasteable. Run them in order.

---

## 0. What you need installed first

Check what you already have:

```bash
docker --version
docker compose version
node --version
python3 --version
git --version
```

If any are missing:

| Tool | Why | Install |
|---|---|---|
| Docker + Docker Compose | Runs all 9 services | https://docs.docker.com/get-docker/ |
| Node.js 22+ | Only needed if you want to run the frontend outside Docker | https://nodejs.org |
| Python 3.12+ | Only needed if you want to run a backend service outside Docker | https://python.org |
| k6 | Load testing tool, proves zero oversells | see §6 below |

**If you have Docker, you technically don't need Node or Python installed locally** — everything runs inside containers. Node/Python are only useful for faster local iteration on one service at a time.

---

## 1. Unpack the project

```bash
tar -xzf flashgate-v2.tar.gz
cd flashgate
```

You should see:

```
flashgate/
├── frontend/          Next.js app
├── backend/            7 Python services + 2 workers
├── infra/               Terraform (Oracle Cloud)
├── k6/                   Load tests
├── nginx/               API gateway config
├── docker-compose.yml
├── Makefile
└── .env.example
```

---

## 2. Configure environment variables

```bash
cp .env.example .env
```

Open `.env` in any editor. For local testing, you only **must** change one thing — everything else has working defaults:

```bash
# Generate a real secret instead of the placeholder
JWT_SECRET=$(openssl rand -hex 32)
```

Then manually paste that value into `.env` replacing the `JWT_SECRET=` line. Or do it in one command:

```bash
sed -i.bak "s|JWT_SECRET=.*|JWT_SECRET=$(openssl rand -hex 32)|" .env
```

**Everything else can stay as placeholder values for local testing**, because:
- `STRIPE_SECRET_KEY` — payment service only activates real Stripe calls for paid events. Free events skip it entirely. Leave the placeholder.
- `RESEND_API_KEY` — the notification worker will try to send emails and fail silently (logged, not crashing) if this is a placeholder. Fine for testing the core flow.

If you want **real emails** and **real Stripe test-mode payments**, see §8 at the bottom.

---

## 3. Start everything

One command brings up all 9 services — Postgres, Redis, RabbitMQ, 5 FastAPI services, 2 workers, frontend, and Nginx:

```bash
make up
```

This is equivalent to `docker compose up -d --build`. First run takes 3–6 minutes (building images). Subsequent runs take seconds.

Watch it boot:

```bash
make logs
```

Press `Ctrl+C` to stop watching logs (doesn't stop the services).

### Check everything is actually healthy

```bash
docker compose ps
```

You want to see all containers as `Up` or `Up (healthy)`. If anything says `Restarting` or `Exited`, see §9 Troubleshooting.

Quick health check on the gateway:

```bash
curl http://localhost:8000/health
```

Expected: `{"status":"ok","gateway":"nginx"}`

---

## 4. Set up the database

The containers are running but the database tables don't exist yet. Run migrations:

```bash
make migrate
```

This runs Alembic against the Postgres container and creates all tables (organizers, events, inventory, users, orders, payments, notification_log) plus the Row-Level-Security policy.

If this command fails with a connection error, Postgres probably isn't ready yet — wait 10 seconds and retry:

```bash
sleep 10 && make migrate
```

---

## 5. Open the app and try it manually

| What | URL |
|---|---|
| Frontend (buyer + organizer UI) | http://localhost:3000 |
| API gateway | http://localhost:8000 |
| RabbitMQ management UI | http://localhost:15672 (login: `guest` / `guest`) |

### Manual walkthrough — do this once to confirm everything works

1. Go to **http://localhost:3000**
2. Click **"Create your event"** → sign up as an organizer (any email/password)
3. Create a new event:
   - Name: `Test Concert`
   - Tickets: `10`
   - Pricing: **Free event** (simplest — no Stripe needed)
4. On the review step, click **Create Event**
5. On the event page, click **Publish & Go Live**
6. Copy the event link (e.g. `flashgate.live/e/test-concert`) — open it in an **incognito/private window** so you're a different "buyer"
7. In the incognito window, register as a buyer, click **Join Queue**
8. You should see the queue number animate, then get admitted (since only you're in queue, it's instant)
9. Complete checkout → you should land on a confirmation page with a QR code
10. Go back to your organizer tab and refresh the event dashboard — you should see **Tickets Sold: 1**

If all 10 steps work, the whole stack is functioning correctly end to end.

---

## 6. Install k6 (for load testing)

k6 is the tool that proves the zero-oversell guarantee under real concurrent load. Install it:

**macOS:**
```bash
brew install k6
```

**Linux (Debian/Ubuntu):**
```bash
sudo gpg -k
sudo gpg --no-default-keyring --keyring /usr/share/keyrings/k6-archive-keyring.gpg \
  --keyserver hkp://keyserver.ubuntu.com:80 --recv-keys C5AD17C747E3415A3642D57D77C6C491D6AC1D69
echo "deb [signed-by=/usr/share/keyrings/k6-archive-keyring.gpg] https://dl.k6.io/deb stable main" \
  | sudo tee /etc/apt/sources.list.d/k6.list
sudo apt-get update && sudo apt-get install k6
```

**Windows:**
```powershell
winget install k6 --source winget
```

Verify:
```bash
k6 version
```

---

## 7. Run the load test — prove zero oversells

This is the actual test that matters. It creates a 500-ticket event and throws up to 10,000 simulated concurrent buyers at it, then verifies not a single extra ticket was sold.

### Step 1 — seed a fresh load-test event

```bash
make seed-load-test
```

This creates an event called `load-test-event` with 500 free tickets and publishes it.

### Step 2 — run the stampede

**Light version** (1,000 virtual users, ~2 minutes, good first test on a laptop):
```bash
make load-test-ci
```

**Full version** (10,000 virtual users, ~90 seconds, matches the PRD claim):
```bash
make load-test
```

You'll see k6's live terminal dashboard with request rates, latencies, and your custom metrics (`oversell_count`, `hold_granted`, `hold_rejected`) updating in real time.

**What to look for in the k6 summary at the end:**

```
oversell_count..................: 0       ← MUST be exactly 0
hold_granted.....................: 500     ← should roughly match total_inventory
hold_rejected....................: 9500+   ← everyone else, correctly told "sold out"
✓ oversell_count..................: count==0
✓ http_req_failed.................: rate<0.05
```

If `oversell_count` shows anything other than `0`, something is broken — stop and investigate, don't proceed.

### Step 3 — independently verify (don't just trust the k6 summary)

```bash
make verify-oversell
```

This hits the inventory service directly and checks three things:

```
✓ PASS: Sold count (500) does not exceed inventory (500)
✓ PASS: Redis and Postgres counts match exactly
✓ PASS: flashgate_oversell_count metric = 0

✓ WEEK 3 GATE PASSED — proceed with roadmap
```

This script is the actual proof artifact — it queries Postgres and Redis directly rather than trusting what the load generator self-reported, which is the right way to validate a concurrency guarantee.

### Step 4 — reset and re-test (optional)

To run the load test again from scratch:

```bash
make down
make up
sleep 10
make migrate
make seed-load-test
make load-test
make verify-oversell
```

---

## 8. Testing individual pieces (more detailed / advanced)

### 8a. Watch the queue admission in real time

```bash
# Watch admission service logs while buyers join
docker compose logs -f admission
```

In another terminal, open the load test event's queue page in a browser and watch the position update every 5 seconds — cross-reference with the logs.

### 8b. Inspect the database directly

```bash
docker compose exec postgres psql -U flashgate -d flashgate
```

Useful queries once inside:
```sql
-- See all events and their inventory
SELECT name, slug, status, total_inventory FROM events;

-- Check for oversells the hard way
SELECT e.name, e.total_inventory, i.available_count, i.version,
       (SELECT count(*) FROM orders o WHERE o.event_id = e.id AND o.status = 'CONFIRMED') AS confirmed_orders
FROM events e JOIN inventory i ON i.event_id = e.id;
-- confirmed_orders should NEVER exceed total_inventory

\q   -- to exit
```

### 8c. Inspect Redis directly

```bash
docker compose exec redis redis-cli
```

```
GET inventory:<event_id>      # remaining count, fast-path counter
ZCARD queue:<event_id>         # how many people in queue
SCARD active:<event_id>        # how many currently admitted
KEYS hold:*                    # active 10-minute holds
exit
```

### 8d. Check Prometheus metrics directly

Each service exposes metrics:

```bash
curl http://localhost:8003/metrics | grep flashgate_oversell
curl http://localhost:8003/metrics | grep flashgate_hold
curl http://localhost:8002/metrics | grep flashgate_queue_depth
```

### 8e. Test the reaper worker (hold expiry)

1. Join a queue, get admitted, reach checkout — but **don't pay**
2. Watch the reaper worker logs:
   ```bash
   docker compose logs -f reaper-worker
   ```
3. Wait 10+ minutes (the hold TTL) — within 30 seconds after expiry you should see a log line like `Reaper: expired 1 holds, inventory returned to pool`
4. Confirm the ticket count went back up on the event page

### 8f. Run backend syntax/compile checks without Docker

```bash
cd backend
python3 -m py_compile shared/*.py catalog_service/main.py admission_service/main.py \
  inventory_service/main.py order_service/main.py payment_service/main.py \
  notification_worker/worker.py reaper_worker/worker.py
echo "exit code: $?"   # 0 means all clean
```

### 8g. Run frontend type-check / build check without Docker

```bash
cd frontend
npm install
npm run build
```

A clean build with no red errors confirms all TypeScript and page routing is correct.

### 8h. Run frontend in dev mode (hot reload, for UI tweaking)

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:3000 — but you'll need the backend running too (`make up` in another terminal) for it to actually work, since the frontend calls the API gateway at `localhost:8000`.

---

## 9. Troubleshooting

**A container keeps restarting:**
```bash
docker compose logs <service-name>
# e.g. docker compose logs catalog
```
Most common cause: Postgres wasn't ready when the service started. Services have healthchecks and `depends_on` conditions, but if you see connection refused errors, just restart:
```bash
docker compose restart catalog admission inventory order payment
```

**Port already in use (e.g. "port 5432 already allocated"):**
You likely have a local Postgres/Redis already running on your machine. Either stop it, or change the host-side port in `docker-compose.yml` (left side of the `"5432:5432"` mapping).

**`make migrate` fails with "could not connect":**
```bash
docker compose ps postgres   # confirm it says "healthy"
sleep 10
make migrate
```

**Frontend shows blank page / network errors in browser console:**
Check that `NEXT_PUBLIC_API_URL` in `.env` points to `http://localhost:8000` (the Nginx gateway), and that `docker compose ps` shows `nginx` as `Up`.

**k6 load test fails immediately with connection errors:**
```bash
curl http://localhost:8000/health
```
If this fails, the gateway isn't up — run `make up` first and wait for all healthchecks to pass before load testing.

**Want to start completely fresh (wipe all data):**
```bash
make clean    # docker compose down -v --remove-orphans, deletes all volumes
make up
sleep 15
make migrate
```

---

## 10. Stopping everything

```bash
make down          # stops containers, keeps data
# or
make clean          # stops containers AND deletes all data volumes
```

---

## 11. Quick reference — every command in one place

```bash
# Setup
cp .env.example .env
sed -i.bak "s|JWT_SECRET=.*|JWT_SECRET=$(openssl rand -hex 32)|" .env

# Start
make up
make logs                          # optional, watch boot
make migrate

# Manual smoke test
open http://localhost:3000          # or just visit it in a browser

# Load testing
make seed-load-test
make load-test-ci                   # quick, 1k VUs
make load-test                      # full, 10k VUs
make verify-oversell                # the real proof

# Debugging
docker compose ps
docker compose logs -f <service>
docker compose exec postgres psql -U flashgate -d flashgate
docker compose exec redis redis-cli

# Stop
make down
make clean                          # wipes data too
```

---

## 12. Optional: real Stripe + real emails

Only needed if you want to test paid events or actually receive confirmation emails.

**Stripe (test mode, free):**
1. Sign up at https://dashboard.stripe.com/register
2. Get your test secret key (starts with `sk_test_`) from https://dashboard.stripe.com/test/apikeys
3. Put it in `.env`: `STRIPE_SECRET_KEY=sk_test_...`
4. `docker compose restart payment`
5. Create a paid event and check out using card `4242 4242 4242 4242`, any future expiry, any CVC

**Resend (email, free tier 3k/month):**
1. Sign up at https://resend.com
2. Verify a sending domain or use their sandbox
3. Get your API key, put it in `.env`: `RESEND_API_KEY=re_...`
4. `docker compose restart notification-worker`
5. Buy a ticket — a real QR-coded email should arrive
