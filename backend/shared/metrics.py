"""Prometheus metrics — every metric from PRD §13, explainable to an interviewer."""
from prometheus_client import Counter, Histogram, Gauge, CollectorRegistry

# Use default registry
from prometheus_client import REGISTRY

# ─── Queue & Admission ────────────────────────────────────────────────────────
queue_depth = Gauge(
    "flashgate_queue_depth",
    "Number of buyers currently waiting in queue",
    ["event_id"],
)

admission_rate = Counter(
    "flashgate_admission_total",
    "Total buyers admitted from queue to purchase window",
    ["event_id"],
)

ws_connections_active = Gauge(
    "flashgate_ws_connections_active",
    "Live WebSocket connections to admission service",
)

# ─── Inventory / Hold ─────────────────────────────────────────────────────────
hold_granted_total = Counter(
    "flashgate_hold_granted_total",
    "Redis Lua script hold grants (fast path success)",
)

hold_rejected_total = Counter(
    "flashgate_hold_rejected_total",
    "Redis Lua script hold rejections (sold out at fast path)",
)

hold_expired_total = Counter(
    "flashgate_hold_expired_total",
    "Holds released by reaper worker (buyer timeout)",
)

# ─── Orders & Payments ────────────────────────────────────────────────────────
order_throughput = Counter(
    "flashgate_order_throughput_total",
    "Total confirmed orders",
    ["event_id"],
)

payment_latency_seconds = Histogram(
    "flashgate_payment_latency_seconds",
    "Stripe payment latency in seconds",
    buckets=[0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0],
)

# ─── Safety: Oversell Counter (MUST ALWAYS BE 0) ──────────────────────────────
oversell_count = Counter(
    "flashgate_oversell_count",
    "Number of oversells detected — MUST be 0. If > 0, fire alarm.",
)

# ─── Notifications ────────────────────────────────────────────────────────────
email_sent_total = Counter(
    "flashgate_email_sent_total",
    "Emails delivered via Resend API",
    ["type"],  # confirmation | sellout
)

email_failed_total = Counter(
    "flashgate_email_failed_total",
    "Email delivery failures via Resend API",
    ["type"],
)

# ─── HTTP latency (per service) ───────────────────────────────────────────────
http_request_duration = Histogram(
    "flashgate_http_request_duration_seconds",
    "HTTP request latency per endpoint",
    ["service", "method", "path", "status"],
    buckets=[0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5],
)
