#!/usr/bin/env bash
# Seeds a load-test event before running k6/concurrency-gate.js
# Usage: ./k6/setup-load-test.sh [total_inventory]

set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:8000}"
TOTAL_INVENTORY="${1:-500}"
EVENT_SLUG="${EVENT_SLUG:-load-test-event}"

echo "-> Registering load-test organizer..."
ORG_RESP=$(curl -sS -X POST "$BASE_URL/org/auth/register" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json" \
  -d '{"email":"loadtest-org@example.com","password":"loadtest12345","name":"Load Test Org"}')

ORG_TOKEN=$(echo "$ORG_RESP" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('access_token',''))" 2>/dev/null || true)

if [ -z "$ORG_TOKEN" ]; then
  echo "-> Organizer exists, logging in instead..."
  ORG_RESP=$(curl -fsS -X POST "$BASE_URL/org/auth/login" \
    -H "Content-Type: application/json" \
    -H "Accept: application/json" \
    -d '{"email":"loadtest-org@example.com","password":"loadtest12345"}')
  ORG_TOKEN=$(echo "$ORG_RESP" | python3 -c "import sys,json; print(json.load(sys.stdin)['access_token'])")
fi

echo "-> Creating event ($EVENT_SLUG) with $TOTAL_INVENTORY tickets..."
EVENT_RESP=$(curl -sS -w "\n%{http_code}" -X POST "$BASE_URL/org/events" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json" \
  -H "Authorization: Bearer $ORG_TOKEN" \
  -d "{\"name\":\"Load Test Event\",\"slug\":\"$EVENT_SLUG\",\"total_inventory\":$TOTAL_INVENTORY,\"price_paise\":0}")

EVENT_STATUS=$(echo "$EVENT_RESP" | tail -n1)
EVENT_BODY=$(echo "$EVENT_RESP" | sed '$d')

if [ "$EVENT_STATUS" -ne 200 ] && [ "$EVENT_STATUS" -ne 201 ]; then
  echo "FAIL: Event creation returned HTTP $EVENT_STATUS: $EVENT_BODY" >&2
  exit 1
fi

EVENT_ID=$(echo "$EVENT_BODY" | python3 -c "import sys,json; print(json.load(sys.stdin)['id'])")

echo "-> Publishing event $EVENT_ID..."
curl -fsS -X POST "$BASE_URL/org/events/$EVENT_ID/publish" \
  -H "Accept: application/json" \
  -H "Authorization: Bearer $ORG_TOKEN" > /dev/null

echo "OK: Load test event ready: $EVENT_SLUG ($TOTAL_INVENTORY tickets, id=$EVENT_ID)"
echo "    Run: k6 run --vus 10000 --duration 90s k6/concurrency-gate.js"
