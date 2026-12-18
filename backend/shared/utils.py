"""Shared utility helpers for UUID validation, Stripe key detection, and idle reaper signaling."""
import asyncio
import time
import uuid
from fastapi import HTTPException

_hold_watch_until: float = 0.0
_reaper_wake_event: asyncio.Event | None = None
_reaper_wake_loop: asyncio.AbstractEventLoop | None = None


def get_reaper_wake_event() -> asyncio.Event:
    global _reaper_wake_event, _reaper_wake_loop
    running_loop = asyncio.get_running_loop()
    if _reaper_wake_event is None or _reaper_wake_loop is not running_loop:
        _reaper_wake_event = asyncio.Event()
        _reaper_wake_loop = running_loop
    return _reaper_wake_event


def mark_hold_activity(ttl_seconds: int = 720) -> None:
    """Signal unified reaper that active holds/orders exist and Postgres should be polled."""
    global _hold_watch_until
    deadline = time.monotonic() + max(60, ttl_seconds)
    if deadline > _hold_watch_until:
        _hold_watch_until = deadline
    if _reaper_wake_event is not None:
        try:
            running_loop = asyncio.get_running_loop()
        except RuntimeError:
            running_loop = None
        if running_loop is None or running_loop is _reaper_wake_loop:
            _reaper_wake_event.set()


def has_hold_activity() -> bool:
    return time.monotonic() < _hold_watch_until


def clear_hold_activity() -> None:
    global _hold_watch_until
    _hold_watch_until = 0.0


def parse_uuid(value: str, field: str = "id") -> uuid.UUID:
    """Parse a UUID string or raise HTTP 400."""
    try:
        return uuid.UUID(str(value))
    except (ValueError, AttributeError, TypeError):
        raise HTTPException(status_code=400, detail=f"Invalid {field} format")


def is_real_stripe_key(key: str | None) -> bool:
    """Return True if key is a real Stripe secret key (not empty or placeholder)."""
    if not key:
        return False
    normalized = key.strip()
    if not (normalized.startswith("sk_test_") or normalized.startswith("sk_live_")):
        return False
    lowered = normalized.lower()
    placeholders = ("placeholder", "your_key", "replace_me", "changeme", "example")
    return not any(marker in lowered for marker in placeholders)
