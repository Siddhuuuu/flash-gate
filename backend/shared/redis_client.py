"""Redis client + atomic Lua scripts for zero-oversell inventory and queue state."""
import os
import time
import redis.asyncio as aioredis
from redis.asyncio import Redis
from redis.exceptions import NoScriptError

REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")
ACTIVE_SLOT_TTL_SECONDS = 660
EVENTS_QUEUED_KEY = "events:queued"

_redis_pool: Redis | None = None


def get_redis_url() -> str:
    url = os.getenv("REDIS_URL", REDIS_URL).strip().strip('"').strip("'")
    if not url:
        return "redis://localhost:6379/0"
    if url.startswith("redis://") and ".upstash.io" in url.lower():
        url = "rediss://" + url[len("redis://"):]
    return url


async def get_redis() -> Redis:
    global _redis_pool
    if _redis_pool is None:
        url = get_redis_url()
        max_conns = int(
            os.getenv(
                "REDIS_MAX_CONNECTIONS",
                "25" if os.getenv("UNIFIED_CLOUD_MODE", "").lower() == "true" else "100",
            )
        )
        _redis_pool = aioredis.from_url(
            url,
            encoding="utf-8",
            decode_responses=True,
            max_connections=max_conns,
            socket_connect_timeout=5,
            socket_timeout=10,
            retry_on_timeout=True,
            health_check_interval=30,
        )
    return _redis_pool


async def close_redis() -> None:
    global _redis_pool, _hold_script, _hold_script_client, _release_script, _release_script_client
    _hold_script = None
    _hold_script_client = None
    _release_script = None
    _release_script_client = None
    if _redis_pool is not None:
        await _redis_pool.aclose()
        _redis_pool = None


# ─── Lua Scripts: Atomic Hold & Atomic Release ────────────────────────────────
# Phase 1 of two-phase reservation (PRD §7).
# Checks duplicate hold first (-2), missing key (-1), sold out (0), else DECR + SETEX (1).
INVENTORY_HOLD_SCRIPT = """
if redis.call('EXISTS', KEYS[2]) == 1 then
  return -2  -- hold already exists for user+event
end
local available = redis.call('GET', KEYS[1])
if available == false then
  return -1  -- key doesn't exist (event not initialized)
end
if tonumber(available) <= 0 then
  return 0   -- sold out
end
redis.call('DECR', KEYS[1])
redis.call('SETEX', KEYS[2], tonumber(ARGV[1]), '1')
return 1     -- hold granted
"""

# Atomic hold release: only INCR inventory if hold key actually existed and was deleted.
RELEASE_HOLD_SCRIPT = """
if redis.call('DEL', KEYS[2]) == 1 then
  redis.call('INCR', KEYS[1])
  return 1
end
return 0
"""

_hold_script = None
_hold_script_client: Redis | None = None
_release_script = None
_release_script_client: Redis | None = None


async def get_hold_script(r: Redis):
    global _hold_script, _hold_script_client
    if _hold_script is None or _hold_script_client is not r:
        _hold_script = r.register_script(INVENTORY_HOLD_SCRIPT)
        _hold_script_client = r
    return _hold_script


async def get_release_script(r: Redis):
    global _release_script, _release_script_client
    if _release_script is None or _release_script_client is not r:
        _release_script = r.register_script(RELEASE_HOLD_SCRIPT)
        _release_script_client = r
    return _release_script


async def attempt_hold(event_id: str, user_id: str, ttl_seconds: int = 600) -> int:
    """
    Atomic inventory hold.
    Returns: 1=granted, 0=sold_out, -1=event_not_initialized, -2=hold_already_exists
    """
    global _hold_script, _hold_script_client
    r = await get_redis()
    script = await get_hold_script(r)
    inventory_key = f"inventory:{event_id}"
    hold_key = f"hold:{user_id}:{event_id}"
    try:
        result = await script(
            keys=[inventory_key, hold_key],
            args=[ttl_seconds],
        )
    except NoScriptError:
        _hold_script = None
        _hold_script_client = None
        script = await get_hold_script(r)
        result = await script(
            keys=[inventory_key, hold_key],
            args=[ttl_seconds],
        )
    return int(result)


async def release_hold(event_id: str, user_id: str) -> bool:
    """Atomically delete hold key and return 1 inventory unit if hold existed."""
    global _release_script, _release_script_client
    r = await get_redis()
    script = await get_release_script(r)
    hold_key = f"hold:{user_id}:{event_id}"
    inventory_key = f"inventory:{event_id}"
    try:
        result = await script(keys=[inventory_key, hold_key])
    except NoScriptError:
        _release_script = None
        _release_script_client = None
        script = await get_release_script(r)
        result = await script(keys=[inventory_key, hold_key])
    return bool(int(result))


async def clear_hold_marker(event_id: str, user_id: str) -> None:
    """Delete hold marker after order confirmation without returning inventory."""
    r = await get_redis()
    await r.delete(f"hold:{user_id}:{event_id}")


async def incr_inventory(event_id: str, amount: int = 1) -> int:
    """Increment Redis inventory counter (used when hold TTL already expired)."""
    r = await get_redis()
    return int(await r.incrby(f"inventory:{event_id}", amount))


async def init_inventory(event_id: str, count: int) -> None:
    """Initialize Redis inventory counter for an event."""
    r = await get_redis()
    await r.set(f"inventory:{event_id}", count)


async def get_inventory_count_or_none(event_id: str) -> int | None:
    """Return current Redis inventory count or None if key is missing."""
    r = await get_redis()
    val = await r.get(f"inventory:{event_id}")
    return int(val) if val is not None else None


async def get_inventory_count(event_id: str) -> int:
    val = await get_inventory_count_or_none(event_id)
    return val if val is not None else 0


# ─── Queue operations (Virtual Waiting Room) ──────────────────────────────────

async def queue_join(event_id: str, user_id: str, timestamp_ms: float) -> int:
    """Add user to queue and track event in queued set. Returns 1-based position."""
    r = await get_redis()
    key = f"queue:{event_id}"
    await r.zadd(key, {user_id: timestamp_ms}, nx=True)
    await r.sadd(EVENTS_QUEUED_KEY, event_id)
    rank = await r.zrank(key, user_id)
    return (rank or 0) + 1


async def queue_position(event_id: str, user_id: str) -> int | None:
    """Get current 1-based queue position, or None if not in queue."""
    r = await get_redis()
    rank = await r.zrank(f"queue:{event_id}", user_id)
    return (rank + 1) if rank is not None else None


async def queue_depth(event_id: str) -> int:
    r = await get_redis()
    return int(await r.zcard(f"queue:{event_id}"))


async def get_queued_events() -> list[str]:
    """Return event IDs currently registered as having queues."""
    r = await get_redis()
    members = await r.smembers(EVENTS_QUEUED_KEY)
    return list(members)


async def remove_queued_event(event_id: str) -> None:
    """Remove an empty event queue from the active queued set."""
    r = await get_redis()
    await r.srem(EVENTS_QUEUED_KEY, event_id)


async def queue_admit_front(
    event_id: str,
    n: int,
    active_ttl_seconds: int = ACTIVE_SLOT_TTL_SECONDS,
) -> list[str]:
    """Pop front N users from queue and add to active set + active expiry ZSET."""
    if n <= 0:
        return []
    r = await get_redis()
    queue_key = f"queue:{event_id}"
    active_key = f"active:{event_id}"
    active_exp_key = f"active_exp:{event_id}"
    popped = await r.zpopmin(queue_key, count=n)
    user_ids = [uid for uid, _ in popped]
    if user_ids:
        expires_at = time.time() + active_ttl_seconds
        await r.sadd(active_key, *user_ids)
        await r.zadd(active_exp_key, {uid: expires_at for uid in user_ids})
    return user_ids


async def prune_expired_active(event_id: str, now_ts: float | None = None) -> int:
    """Remove expired checkout slots from active:{event_id} and active_exp:{event_id}."""
    r = await get_redis()
    now = now_ts if now_ts is not None else time.time()
    active_key = f"active:{event_id}"
    active_exp_key = f"active_exp:{event_id}"
    expired = await r.zrangebyscore(active_exp_key, "-inf", now)
    if not expired:
        return 0
    await r.srem(active_key, *expired)
    await r.zrem(active_exp_key, *expired)
    return len(expired)


async def is_user_active(event_id: str, user_id: str) -> bool:
    """Return True if user holds a non-expired active checkout slot."""
    r = await get_redis()
    if not await r.sismember(f"active:{event_id}", user_id):
        return False
    exp = await r.zscore(f"active_exp:{event_id}", user_id)
    if exp is not None and float(exp) <= time.time():
        await remove_active_user(event_id, user_id)
        return False
    return True


async def remove_active_user(event_id: str, user_id: str) -> None:
    """Remove user from both active set and active expiry tracking ZSET."""
    r = await get_redis()
    await r.srem(f"active:{event_id}", user_id)
    await r.zrem(f"active_exp:{event_id}", user_id)


async def active_count(event_id: str) -> int:
    r = await get_redis()
    return int(await r.scard(f"active:{event_id}"))


# ─── Rate limiting ─────────────────────────────────────────────────────────────

async def check_rate_limit(key: str, max_requests: int, window_seconds: int) -> bool:
    """Returns True if request is allowed, False if rate limited."""
    r = await get_redis()
    current = await r.incr(key)
    if current == 1:
        await r.expire(key, window_seconds)
    return current <= max_requests
