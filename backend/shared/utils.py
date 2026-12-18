"""Shared utility helpers for UUID validation and Stripe key detection."""
import uuid
from fastapi import HTTPException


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
