/**
 * FlashGate Concurrency Gate — Non-Negotiable Zero-Oversell Test
 *
 * Simulates concurrent buyers hammering a 500-ticket flash sale through the
 * real waiting-room admission flow: register -> queue join/poll -> admission_token
 * -> atomic hold -> order -> pay -> teardown invariant verification.
 *
 * Run full gate: k6 run --vus 10000 --duration 90s k6/concurrency-gate.js
 * Run CI gate:   k6 run --vus 1000 --duration 60s k6/concurrency-gate.js
 */
import http from "k6/http";
import { check, sleep } from "k6";
import { Counter, Trend } from "k6/metrics";

const BASE_URL = __ENV.BASE_URL || "http://localhost:8000";
const EVENT_SLUG = __ENV.EVENT_SLUG || "load-test-event";
const TOTAL_INVENTORY = parseInt(__ENV.TOTAL_INVENTORY || "500", 10);

// Custom metrics
const oversellCount = new Counter("oversell_count");
const holdGranted = new Counter("hold_granted");
const holdRejected = new Counter("hold_rejected");
const queueJoinLatency = new Trend("queue_join_latency");
const holdLatency = new Trend("hold_latency");
const successfulPurchases = new Counter("successful_purchases");

export const options = {
  thresholds: {
    oversell_count: ["count==0"],       // Non-negotiable invariant assertion
    queue_join_latency: ["p(99)<500"],  // p99 join latency target
    hold_latency: ["p(99)<500"],        // p99 hold latency target
    http_req_failed: ["rate<0.05"],     // <5% unexpected infra errors allowed
  },
};

export function setup() {
  const res = http.get(`${BASE_URL}/e/${EVENT_SLUG}`, {
    headers: { Accept: "application/json" },
  });
  if (res.status !== 200) {
    throw new Error(`Setup failed: GET /e/${EVENT_SLUG} returned ${res.status}: ${res.body}`);
  }
  const event = JSON.parse(res.body);
  return {
    eventId: event.id,
    totalInventory: event.total_inventory || TOTAL_INVENTORY,
  };
}

function registerBuyer() {
  const email = `loadtest-${__VU}-${__ITER}-${Date.now()}@example.com`;
  const res = http.post(
    `${BASE_URL}/auth/register`,
    JSON.stringify({ email, password: "loadtest12345", name: `LoadTest VU${__VU}` }),
    {
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
    }
  );
  if (res.status !== 201) return null;
  const body = JSON.parse(res.body);
  return { token: body.access_token, email };
}

export default function (data) {
  const auth = registerBuyer();
  if (!auth) return;

  const { token, email } = auth;
  const authHeaders = {
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
    },
  };

  // 1. Fetch event
  const eventRes = http.get(`${BASE_URL}/e/${EVENT_SLUG}`, {
    headers: { Accept: "application/json" },
  });
  if (eventRes.status !== 200) return;
  const event = JSON.parse(eventRes.body);

  // 2. Join queue
  const joinStart = Date.now();
  const joinRes = http.post(`${BASE_URL}/queue/${event.id}/join`, null, authHeaders);
  queueJoinLatency.add(Date.now() - joinStart);

  if (joinRes.status !== 200) return;
  const joinData = JSON.parse(joinRes.body);

  // 3. Extract admission_token if immediately admitted, else poll status until admitted
  let admissionToken = joinData.admission_token || joinData.token || null;
  let admitted = joinData.status === "admitted" && Boolean(admissionToken);

  const maxPolls = 25;
  for (let attempt = 0; !admitted && attempt < maxPolls; attempt++) {
    sleep(1);
    const statusRes = http.get(`${BASE_URL}/queue/${event.id}/status`, authHeaders);
    if (statusRes.status !== 200) break;
    const statusData = JSON.parse(statusRes.body);
    if (statusData.status === "not_queued") break;
    if (statusData.status === "admitted") {
      admissionToken = statusData.admission_token || statusData.token || null;
      if (admissionToken) {
        admitted = true;
        break;
      }
    }
  }

  // Never attempt blind holds without a valid admission_token
  if (!admitted || !admissionToken) {
    return;
  }

  // 4. Attempt atomic inventory hold
  const holdStart = Date.now();
  const holdRes = http.post(
    `${BASE_URL}/inventory/${event.id}/hold`,
    JSON.stringify({ admission_token: admissionToken }),
    {
      headers: authHeaders.headers,
      responseCallback: http.expectedStatuses(200, 403, 409),
    }
  );
  holdLatency.add(Date.now() - holdStart);

  check(holdRes, {
    "hold returned 200 or expected 409/403": (r) =>
      r.status === 200 || r.status === 409 || r.status === 403,
  });

  if (holdRes.status === 200) {
    holdGranted.add(1);

    // 5. Create order using the exact registered buyer email + confirm free payment
    const orderRes = http.post(
      `${BASE_URL}/orders`,
      JSON.stringify({
        event_id: event.id,
        name: `LoadTest VU${__VU}`,
        email,
      }),
      authHeaders
    );

    if (orderRes.status === 200) {
      const order = JSON.parse(orderRes.body);
      const payRes = http.post(
        `${BASE_URL}/orders/${order.order_id}/pay`,
        JSON.stringify({ idempotency_key: `${__VU}-${__ITER}-${Date.now()}` }),
        authHeaders
      );
      check(payRes, {
        "payment confirmed": (r) => r.status === 200,
      });
      if (payRes.status === 200) {
        successfulPurchases.add(1);
      }
    }
  } else if (holdRes.status === 409 || holdRes.status === 403) {
    holdRejected.add(1);
  }

  sleep(Math.random() * 1.5);
}

export function teardown(data) {
  if (!data || !data.eventId) {
    console.error("Teardown error: missing eventId from setup");
    oversellCount.add(1);
    return;
  }

  const invRes = http.get(`${BASE_URL}/inventory/${data.eventId}`, {
    headers: { Accept: "application/json" },
  });
  if (invRes.status !== 200) {
    console.error(`Teardown failed: GET /inventory/${data.eventId} returned ${invRes.status}`);
    oversellCount.add(1);
    return;
  }

  const inv = JSON.parse(invRes.body);
  const pgCount = inv.postgres_count;
  const redisCount = inv.redis_count;
  const total = data.totalInventory || TOTAL_INVENTORY;

  if (pgCount === null || pgCount === undefined || pgCount < 0) {
    console.error(`OVERSELL DETECTED: postgres_count=${pgCount}`);
    oversellCount.add(1);
  }
  if (redisCount === null || redisCount === undefined || redisCount < 0) {
    console.error(`OVERSELL DETECTED: redis_count=${redisCount}`);
    oversellCount.add(1);
  }
  if (redisCount !== pgCount) {
    console.error(`INVENTORY DRIFT: redis_count=${redisCount}, postgres_count=${pgCount}`);
    oversellCount.add(1);
  }

  const sold = total - pgCount;
  if (sold > total) {
    console.error(`OVERSELL DETECTED: sold=${sold} > total=${total}`);
    oversellCount.add(1);
  }
}
