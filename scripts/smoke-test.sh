#!/usr/bin/env bash
# FlashGate Pre-Flight End-to-End Smoke Test (Bash)
set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:8000}"

pass() { echo "[PASS] $1"; }
fail() { echo "[FAIL] $1"; exit 1; }

echo "=== FlashGate Live Smoke Test ($BASE_URL) ==="

# 1. Health & PWA assets
curl -sf "$BASE_URL/health" | grep -q '"gateway":"nginx"' && pass "Nginx /health returns ok" || fail "/health check failed"
curl -sf "$BASE_URL/manifest.webmanifest" | grep -q 'FlashGate' && pass "PWA /manifest.webmanifest returns HTTP 200" || fail "manifest.webmanifest check failed"
curl -sf "$BASE_URL/icon.svg" | grep -q '<svg' && pass "PWA /icon.svg returns HTTP 200" || fail "icon.svg check failed"
curl -sf -H "Accept: text/html" "$BASE_URL/" | grep -q 'viewport' && pass "Home page / renders HTML with viewport meta" || fail "Home page check failed"

# 2. Nginx Same-Origin Disambiguation & Security
curl -sf -H "Accept: text/html,application/xhtml+xml" "$BASE_URL/events" | grep -qi '<html' && pass "Browser Accept: text/html on /events hits Next.js" || fail "/events HTML route failed"
curl -sf -H "Accept: text/html,application/xhtml+xml" "$BASE_URL/orders" | grep -qi '<html' && pass "Browser Accept: text/html on /orders hits Next.js" || fail "/orders HTML route failed"

ORDERS_API_CODE=$(curl -s -o /dev/null -w "%{http_code}" -H "X-FG-Client: api" -H "Accept: application/json" "$BASE_URL/orders")
if [ "$ORDERS_API_CODE" = "401" ] || [ "$ORDERS_API_CODE" = "403" ]; then
  pass "API X-FG-Client: api on /orders routes to order_service ($ORDERS_API_CODE)"
else
  fail "Expected 401/403 from order_service on /orders, got $ORDERS_API_CODE"
fi

PAYMENTS_CODE=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" -d '{}' "$BASE_URL/payments/charge")
if [ "$PAYMENTS_CODE" = "404" ] || [ "$PAYMENTS_CODE" = "405" ]; then
  pass "Public /payments/charge blocked by Nginx ($PAYMENTS_CODE)"
else
  fail "Expected 404/405 for /payments/charge, got $PAYMENTS_CODE"
fi

# 3. Demo Auth
ORG_TOKEN=$(curl -sf -X POST "$BASE_URL/auth/demo-login" -H "Content-Type: application/json" -H "X-FG-Client: api" -d '{"role":"organizer"}' | python3 -c "import sys,json; print(json.load(sys.stdin)['access_token'])")
[ -n "$ORG_TOKEN" ] && pass "Demo organizer login returns access_token" || fail "Demo organizer login failed"

BUYER_TOKEN=$(curl -sf -X POST "$BASE_URL/auth/demo-login" -H "Content-Type: application/json" -H "X-FG-Client: api" -d '{"role":"buyer"}' | python3 -c "import sys,json; print(json.load(sys.stdin)['access_token'])")
[ -n "$BUYER_TOKEN" ] && pass "Demo buyer login returns access_token" || fail "Demo buyer login failed"

# 4. Seeded Live Event
EVENT_ID=$(curl -sf -H "X-FG-Client: api" -H "Accept: application/json" "$BASE_URL/events" | python3 -c "import sys,json; evs=json.load(sys.stdin); live=[e for e in evs if e.get('status')=='live']; print(live[0]['id'] if live else '')")
[ -n "$EVENT_ID" ] && pass "Found live event ($EVENT_ID)" || fail "No live event found"

# 5. Initial Telemetry
T1=$(curl -sf -H "X-FG-Client: api" -H "Authorization: Bearer $ORG_TOKEN" "$BASE_URL/org/events/$EVENT_ID/telemetry")
python3 -c "import sys,json; t=json.loads(sys.argv[1]); assert t['in_sync'] is True and t['oversell_count']==0" "$T1" && pass "Initial telemetry in_sync==true and oversell_count==0" || fail "Initial telemetry failed: $T1"

# 6. Simulate Stampede + Wait 5s + Verify
SIM=$(curl -sf -X POST -H "Content-Type: application/json" -H "X-FG-Client: api" -H "Authorization: Bearer $ORG_TOKEN" -d '{"virtual_users":25,"abandon_rate":0.3}' "$BASE_URL/org/events/$EVENT_ID/simulate-stampede")
python3 -c "import sys,json; s=json.loads(sys.argv[1]); assert s['started'] is True and s['virtual_users']==25" "$SIM" && pass "Stampede simulation started" || fail "Simulate stampede failed: $SIM"

echo "Waiting 5s for synthetic stampede wave..."
sleep 5

T2=$(curl -sf -H "X-FG-Client: api" -H "Authorization: Bearer $ORG_TOKEN" "$BASE_URL/org/events/$EVENT_ID/telemetry")
python3 -c "import sys,json; t=json.loads(sys.argv[1]); assert t['oversell_count']==0 and t['in_sync'] is True and t['redis_available']==t['postgres_available']; print(f\"[PASS] Post-stampede invariant verified: oversell=0, redis=pg={t['redis_available']}, confirmed={t['confirmed_count']}, pending={t['pending_holds_count']}, reclaimed={t['expired_reclaimed_count']}\")" "$T2"
