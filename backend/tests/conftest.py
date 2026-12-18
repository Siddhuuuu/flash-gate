"""Shared fixtures and in-memory Redis/DB test doubles for backend unit tests."""
from __future__ import annotations

import os
import sys
import time
from typing import Any
from unittest.mock import AsyncMock, MagicMock

import pytest

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)


class FakeScript:
    """Executes Redis Lua script semantics in memory for unit tests."""

    def __init__(self, redis_client: "FakeRedis", script_text: str):
        self.redis = redis_client
        self.script_text = script_text

    async def __call__(self, keys: list[str], args: list[Any] | None = None):
        args = args or []
        if "EXISTS" in self.script_text and "DECR" in self.script_text:
            inv_key, hold_key = keys[0], keys[1]
            ttl = int(args[0])
            if await self.redis.exists(hold_key):
                return -2
            available = await self.redis.get(inv_key)
            if available is None:
                return -1
            if int(available) <= 0:
                return 0
            await self.redis.decr(inv_key)
            await self.redis.setex(hold_key, ttl, "1")
            return 1

        if "DEL" in self.script_text and "INCR" in self.script_text:
            inv_key, hold_key = keys[0], keys[1]
            deleted = await self.redis.delete(hold_key)
            if deleted == 1:
                await self.redis.incr(inv_key)
                return 1
            return 0

        raise NotImplementedError("Unsupported Lua script in FakeRedis")


class FakeRedis:
    """In-memory async Redis replacement supporting strings, sets, zsets, TTLs, and scripts."""

    def __init__(self):
        self.kv: dict[str, str] = {}
        self.expiries: dict[str, float] = {}
        self.sets: dict[str, set[str]] = {}
        self.zsets: dict[str, dict[str, float]] = {}

    def _purge_if_expired(self, key: str) -> None:
        exp = self.expiries.get(key)
        if exp is not None and time.time() >= exp:
            self.expiries.pop(key, None)
            self.kv.pop(key, None)

    def register_script(self, script_text: str) -> FakeScript:
        return FakeScript(self, script_text)

    async def get(self, key: str) -> str | None:
        self._purge_if_expired(key)
        return self.kv.get(key)

    async def set(self, key: str, value: Any) -> bool:
        self.expiries.pop(key, None)
        self.kv[key] = str(value)
        return True

    async def setex(self, key: str, ttl_seconds: int, value: Any) -> bool:
        self.kv[key] = str(value)
        self.expiries[key] = time.time() + ttl_seconds
        return True

    async def exists(self, key: str) -> int:
        self._purge_if_expired(key)
        return 1 if key in self.kv else 0

    async def delete(self, *keys: str) -> int:
        removed = 0
        for key in keys:
            self._purge_if_expired(key)
            existed = False
            if key in self.kv:
                self.kv.pop(key, None)
                existed = True
            if key in self.expiries:
                self.expiries.pop(key, None)
            if key in self.sets:
                self.sets.pop(key, None)
                existed = True
            if key in self.zsets:
                self.zsets.pop(key, None)
                existed = True
            if existed:
                removed += 1
        return removed

    async def incr(self, key: str) -> int:
        return await self.incrby(key, 1)

    async def incrby(self, key: str, amount: int) -> int:
        self._purge_if_expired(key)
        cur = int(self.kv.get(key, "0")) + amount
        self.kv[key] = str(cur)
        return cur

    async def decr(self, key: str) -> int:
        return await self.incrby(key, -1)

    async def expire(self, key: str, ttl_seconds: int) -> bool:
        if key in self.kv or key in self.sets or key in self.zsets:
            self.expiries[key] = time.time() + ttl_seconds
            return True
        return False

    async def sadd(self, key: str, *members: str) -> int:
        s = self.sets.setdefault(key, set())
        before = len(s)
        s.update(str(m) for m in members)
        return len(s) - before

    async def srem(self, key: str, *members: str) -> int:
        s = self.sets.get(key)
        if not s:
            return 0
        removed = 0
        for m in members:
            if str(m) in s:
                s.remove(str(m))
                removed += 1
        return removed

    async def smembers(self, key: str) -> set[str]:
        return set(self.sets.get(key, set()))

    async def sismember(self, key: str, member: str) -> bool:
        return str(member) in self.sets.get(key, set())

    async def scard(self, key: str) -> int:
        return len(self.sets.get(key, set()))

    async def zadd(self, key: str, mapping: dict[str, float], nx: bool = False) -> int:
        z = self.zsets.setdefault(key, {})
        added = 0
        for member, score in mapping.items():
            m = str(member)
            if nx and m in z:
                continue
            if m not in z:
                added += 1
            z[m] = float(score)
        return added

    async def zrank(self, key: str, member: str) -> int | None:
        z = self.zsets.get(key, {})
        m = str(member)
        if m not in z:
            return None
        ordered = sorted(z.items(), key=lambda item: (item[1], item[0]))
        for idx, (name, _) in enumerate(ordered):
            if name == m:
                return idx
        return None

    async def zcard(self, key: str) -> int:
        return len(self.zsets.get(key, {}))

    async def zpopmin(self, key: str, count: int = 1) -> list[tuple[str, float]]:
        z = self.zsets.get(key, {})
        if not z or count <= 0:
            return []
        ordered = sorted(z.items(), key=lambda item: (item[1], item[0]))[:count]
        for member, _ in ordered:
            z.pop(member, None)
        return ordered

    async def zrangebyscore(self, key: str, min_score: str | float, max_score: str | float) -> list[str]:
        z = self.zsets.get(key, {})
        lo = float("-inf") if str(min_score) == "-inf" else float(min_score)
        hi = float("inf") if str(max_score) == "+inf" else float(max_score)
        matched = [(m, s) for m, s in z.items() if lo <= s <= hi]
        matched.sort(key=lambda item: (item[1], item[0]))
        return [m for m, _ in matched]

    async def zscore(self, key: str, member: str) -> float | None:
        return self.zsets.get(key, {}).get(str(member))

    async def zrem(self, key: str, *members: str) -> int:
        z = self.zsets.get(key)
        if not z:
            return 0
        removed = 0
        for m in members:
            if str(m) in z:
                del z[str(m)]
                removed += 1
        return removed


@pytest.fixture
def fake_redis(monkeypatch) -> FakeRedis:
    """Patch shared.redis_client.get_redis across all imported modules to use FakeRedis."""
    r = FakeRedis()

    async def _get_redis():
        return r

    import shared.redis_client as rc

    monkeypatch.setattr(rc, "get_redis", _get_redis)
    monkeypatch.setattr(rc, "_hold_script", None)
    monkeypatch.setattr(rc, "_hold_script_client", None)
    monkeypatch.setattr(rc, "_release_script", None)
    monkeypatch.setattr(rc, "_release_script_client", None)

    for mod_name in (
        "catalog_service.main",
        "admission_service.main",
        "inventory_service.main",
        "order_service.main",
        "reaper_worker.worker",
        "notification_worker.worker",
    ):
        mod = sys.modules.get(mod_name)
        if mod is not None and hasattr(mod, "get_redis"):
            monkeypatch.setattr(mod, "get_redis", _get_redis)

    return r


def make_mock_db() -> MagicMock:
    """Create a lightweight AsyncSession mock for unit tests."""
    db = MagicMock()
    db.add = MagicMock()
    db.flush = AsyncMock()
    db.commit = AsyncMock()
    db.rollback = AsyncMock()
    db.refresh = AsyncMock()
    db.get = AsyncMock(return_value=None)
    db.scalar = AsyncMock(return_value=None)
    db.execute = AsyncMock()
    return db
