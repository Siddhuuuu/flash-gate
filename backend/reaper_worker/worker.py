"""
Reaper Worker — runs every REAPER_INTERVAL seconds
Marks expired PENDING orders EXPIRED, returns inventory units to Postgres + Redis,
removes expired active checkout slots, records reaper:heartbeat, and periodically reconciles.
"""
import os
import sys
import asyncio
from datetime import datetime, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from sqlalchemy import select, update

from shared.database import AsyncSessionLocal
from shared.models import Order, Inventory, Event
from shared.redis_client import (
    get_redis,
    release_hold,
    incr_inventory,
    remove_active_user,
)
from shared.metrics import hold_expired_total
from shared.utils import get_reaper_wake_event, has_hold_activity


def get_idle_reaper_interval_seconds() -> int:
    raw = os.getenv("IDLE_REAPER_INTERVAL")
    if raw is not None and raw.strip():
        return max(30, int(raw))
    return 300

def get_reaper_interval_seconds() -> int:
    raw = os.getenv("REAPER_INTERVAL")
    if raw is not None and raw.strip():
        return max(5, int(raw))
    if os.getenv("UNIFIED_CLOUD_MODE", "").strip().lower() == "true":
        return 60
    return 30


REAPER_INTERVAL_SECONDS = get_reaper_interval_seconds()
RECONCILE_EVERY_N_CYCLES = 10


async def _write_heartbeat() -> None:
    r = await get_redis()
    await r.set("reaper:heartbeat", datetime.now(timezone.utc).isoformat())


async def reap_expired_holds() -> int:
    """
    Find PENDING orders past their expires_at.
    Atomically mark EXPIRED, release Redis hold/counter + active user, and return Postgres inventory.
    Returns count of reaped orders.
    """
    r = await get_redis()
    reaped = 0

    async with AsyncSessionLocal() as db:
        now = datetime.now(timezone.utc)
        result = await db.execute(
            select(Order).where(
                Order.status == "PENDING",
                Order.expires_at < now,
            ).limit(200)
        )
        expired_orders = result.scalars().all()

        for order in expired_orders:
            try:
                res = await db.execute(
                    update(Order)
                    .where(Order.id == order.id, Order.status == "PENDING")
                    .values(status="EXPIRED")
                )
                if res.rowcount != 1:
                    continue

                event_id = str(order.event_id)
                user_id = str(order.user_id)

                result_pg = await db.execute(
                    update(Inventory)
                    .where(Inventory.event_id == order.event_id)
                    .values(available_count=Inventory.available_count + 1)
                    .returning(Inventory.available_count)
                )
                new_count = result_pg.scalar()

                released = await release_hold(event_id, user_id)
                if not released:
                    await incr_inventory(event_id)

                await remove_active_user(event_id, user_id)

                if new_count and new_count > 0:
                    event = await db.get(Event, order.event_id)
                    if event and event.status == "sold_out":
                        event.status = "live"
                        try:
                            await r.delete(f"event:cache:{event.slug}")
                        except Exception:
                            pass

                hold_expired_total.inc()
                reaped += 1

            except Exception as e:
                print(f"Error reaping order {order.id}: {e}")

        await db.commit()

    return reaped


async def reconcile_redis_postgres() -> dict:
    """
    Periodic reconciliation: compare Redis counters vs Postgres.
    Fixes missing Redis keys and logs any drift.
    """
    r = await get_redis()
    fixes = 0
    async with AsyncSessionLocal() as db:
        result = await db.execute(select(Inventory))
        inventories = result.scalars().all()

        for inv in inventories:
            redis_key = f"inventory:{str(inv.event_id)}"
            redis_val = await r.get(redis_key)
            if redis_val is None:
                await r.set(redis_key, inv.available_count)
                fixes += 1
            elif int(redis_val) != inv.available_count:
                print(
                    f"INVENTORY DRIFT for event {inv.event_id}: "
                    f"Redis={redis_val} Postgres={inv.available_count}"
                )

    return {"reconciled": True, "fixes": fixes}


async def run_reaper_cycle(cycle: int = 1) -> int:
    """Run one reaper cycle, update heartbeat, and periodically reconcile."""
    reaped = await reap_expired_holds()
    await _write_heartbeat()
    if cycle > 0 and cycle % RECONCILE_EVERY_N_CYCLES == 0:
        await reconcile_redis_postgres()
    return reaped


async def reaper_loop():
    interval = get_reaper_interval_seconds()
    idle_interval = get_idle_reaper_interval_seconds()
    unified = os.getenv("UNIFIED_CLOUD_MODE", "").strip().lower() == "true"
    print(f"Reaper worker starting — interval: {interval}s (idle: {idle_interval}s)")
    cycle = 0
    needs_final_sweep = False

    while True:
        try:
            if not unified or has_hold_activity() or needs_final_sweep:
                await asyncio.sleep(interval)
                active_before = has_hold_activity()
                cycle += 1
                reaped = await run_reaper_cycle(cycle)
                if reaped > 0:
                    print(f"Reaper: expired {reaped} holds, inventory returned to pool")
                needs_final_sweep = (active_before and not has_hold_activity()) or reaped > 0
                continue

            await _write_heartbeat()
            wake_event = get_reaper_wake_event()
            wake_event.clear()
            if has_hold_activity():
                continue
            try:
                await asyncio.wait_for(wake_event.wait(), timeout=idle_interval)
            except asyncio.TimeoutError:
                pass
        except asyncio.CancelledError:
            raise
        except Exception as e:
            print(f"Reaper loop error: {e}")
            await asyncio.sleep(min(interval, 15))


async def main():
    await asyncio.sleep(5)
    await reconcile_redis_postgres()
    await _write_heartbeat()
    await reaper_loop()


if __name__ == "__main__":
    asyncio.run(main())
