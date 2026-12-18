#!/usr/bin/env bash
# Verifies zero-oversell guarantee after k6/concurrency-gate.js completes.
# Fails strictly (exit 1) if any inventory drift, oversell, or unreachable metric occurs.

set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:8000}"
EVENT_SLUG="${EVENT_SLUG:-load-test-event}"
INVENTORY_METRICS_URL="${INVENTORY_METRICS_URL:-http://localhost:8003/metrics}"
POSTGRES_USER="${POSTGRES_USER:-flashgate}"
POSTGRES_DB="${POSTGRES_DB:-flashgate}"

echo "======================================================="
echo "  FlashGate Concurrency Gate — Post-Test Verification"
echo "======================================================="

EVENT=$(curl -fsS -H "Accept: application/json" "$BASE_URL/e/$EVENT_SLUG")
EVENT_ID=$(echo "$EVENT" | python3 -c "import sys,json; print(json.load(sys.stdin)['id'])")
TOTAL=$(echo "$EVENT" | python3 -c "import sys,json; print(json.load(sys.stdin)['total_inventory'])")

echo ""
echo "Event: $EVENT_SLUG ($EVENT_ID)"
echo "Total inventory: $TOTAL"
echo ""

INV=$(curl -fsS -H "Accept: application/json" "$BASE_URL/inventory/$EVENT_ID")
REDIS_COUNT=$(echo "$INV" | python3 -c "import sys,json; v=json.load(sys.stdin)['redis_count']; print('null' if v is None else int(v))")
PG_COUNT=$(echo "$INV" | python3 -c "import sys,json; v=json.load(sys.stdin)['postgres_count']; print('null' if v is None else int(v))")
IN_SYNC=$(echo "$INV" | python3 -c "import sys,json; print(str(json.load(sys.stdin)['in_sync']).lower())")

echo "Redis available count:    $REDIS_COUNT"
echo "Postgres available count: $PG_COUNT"
echo "In sync:                  $IN_SYNC"

if [ "$REDIS_COUNT" = "null" ] || [ "$PG_COUNT" = "null" ]; then
  echo "FAIL: Missing inventory count (redis=$REDIS_COUNT, postgres=$PG_COUNT)"
  exit 1
fi

CONFIRMED_COUNT=$(docker compose exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc \
  "SELECT COUNT(*) FROM orders WHERE event_id = '$EVENT_ID' AND status = 'CONFIRMED';" | tr -d '[:space:]')
PENDING_COUNT=$(docker compose exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc \
  "SELECT COUNT(*) FROM orders WHERE event_id = '$EVENT_ID' AND status = 'PENDING';" | tr -d '[:space:]')

echo "Postgres CONFIRMED count: $CONFIRMED_COUNT"
echo "Postgres PENDING count:   $PENDING_COUNT"
echo ""

SOLD=$((TOTAL - PG_COUNT))
ACTIVE_OR_CONFIRMED=$((CONFIRMED_COUNT + PENDING_COUNT))
echo "Inventory allocated (total - pg_available): $SOLD / $TOTAL"
echo "Confirmed + Pending orders:                 $ACTIVE_OR_CONFIRMED / $TOTAL"
echo ""

PASS=true

if [ "$PG_COUNT" -lt 0 ] || [ "$REDIS_COUNT" -lt 0 ]; then
  echo "FAIL: Negative inventory detected (redis=$REDIS_COUNT, postgres=$PG_COUNT)"
  PASS=false
else
  echo "PASS: Inventory counts are non-negative"
fi

if [ "$SOLD" -gt "$TOTAL" ]; then
  echo "FAIL: Oversold by $((SOLD - TOTAL)) tickets"
  PASS=false
else
  echo "PASS: Allocated count ($SOLD) does not exceed total inventory ($TOTAL)"
fi

if [ "$CONFIRMED_COUNT" -gt "$TOTAL" ]; then
  echo "FAIL: Postgres CONFIRMED orders ($CONFIRMED_COUNT) exceeds total inventory ($TOTAL)"
  PASS=false
else
  echo "PASS: Postgres CONFIRMED orders ($CONFIRMED_COUNT) <= total inventory ($TOTAL)"
fi

if [ "$ACTIVE_OR_CONFIRMED" -gt "$TOTAL" ]; then
  echo "FAIL: Postgres CONFIRMED + PENDING ($ACTIVE_OR_CONFIRMED) exceeds total inventory ($TOTAL)"
  PASS=false
else
  echo "PASS: Postgres CONFIRMED + PENDING ($ACTIVE_OR_CONFIRMED) <= total inventory ($TOTAL)"
fi

if [ "$REDIS_COUNT" != "$PG_COUNT" ] || [ "$IN_SYNC" != "true" ]; then
  echo "FAIL: Redis/Postgres drift detected ($REDIS_COUNT vs $PG_COUNT, in_sync=$IN_SYNC)"
  PASS=false
else
  echo "PASS: Redis and Postgres counts match exactly"
fi

# Fetch /metrics directly from inventory service (or inside inventory container), never via Nginx
METRICS_RAW=""
if METRICS_RAW=$(curl -fsS "$INVENTORY_METRICS_URL" 2>/dev/null); then
  true
elif METRICS_RAW=$(docker compose exec -T inventory python -c "import urllib.request; print(urllib.request.urlopen('http://localhost:8003/metrics').read().decode())" 2>/dev/null); then
  true
else
  echo "FAIL: Could not reach inventory /metrics endpoint directly or via container exec"
  PASS=false
fi

if [ -n "$METRICS_RAW" ]; then
  METRIC_CHECK=$(printf '%s\n' "$METRICS_RAW" | python3 -c "
import re, sys
text = sys.stdin.read()
m = re.search(r'^flashgate_oversell_count(?:_total)?\s+([0-9eE.+\-]+)', text, re.M)
if not m:
    print('MISSING')
    sys.exit(1)
val = float(m.group(1))
print(val)
sys.exit(0 if val == 0.0 else 1)
" 2>&1 || true)

  if [ "$METRIC_CHECK" = "MISSING" ] || [ -z "$METRIC_CHECK" ]; then
    echo "FAIL: flashgate_oversell_count metric missing from inventory /metrics"
    PASS=false
  elif python3 -c "import sys; sys.exit(0 if float('$METRIC_CHECK') == 0.0 else 1)" 2>/dev/null; then
    echo "PASS: flashgate_oversell_count metric = $METRIC_CHECK"
  else
    echo "FAIL: flashgate_oversell_count metric = $METRIC_CHECK (must be 0)"
    PASS=false
  fi
fi

echo ""
echo "======================================================="
if [ "$PASS" = true ]; then
  echo "  PASS: CONCURRENCY GATE PASSED"
  exit 0
else
  echo "  FAIL: CONCURRENCY GATE FAILED"
  exit 1
fi
