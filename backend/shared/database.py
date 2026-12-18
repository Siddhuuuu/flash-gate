"""Shared database session, URL normalizer (Neon TLS), and base model for all services."""
import os
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase

_UNSUPPORTED_ASYNCPG_PARAMS = {
    "sslmode",
    "channel_binding",
    "sslrootcert",
    "sslcert",
    "sslkey",
    "sslcrl",
    "options",
}


def normalize_database_url(raw_url: str) -> tuple[str, dict]:
    """
    Normalize Postgres URLs for asyncpg + managed TLS providers (e.g. Neon).
    Rewrites postgres:// and postgresql:// to postgresql+asyncpg://, strips libpq-only
    query parameters unsupported by asyncpg, and sets connect_args={"ssl": True} when SSL is needed.
    """
    url = raw_url.strip().strip('"').strip("'")
    if url.startswith("postgres://"):
        url = "postgresql+asyncpg://" + url[len("postgres://"):]
    elif url.startswith("postgresql://"):
        url = "postgresql+asyncpg://" + url[len("postgresql://"):]

    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    raw_params = parse_qsl(parsed.query, keep_blank_values=True)

    ssl_requested = False
    ssl_explicitly_disabled = False
    kept_params: list[tuple[str, str]] = []

    for key, val in raw_params:
        k_lower = key.lower()
        v_lower = val.strip().lower()
        if k_lower == "sslmode":
            if v_lower == "disable":
                ssl_explicitly_disabled = True
            else:
                ssl_requested = True
            continue
        if k_lower == "ssl":
            if v_lower in ("true", "1", "require"):
                ssl_requested = True
            elif v_lower in ("false", "0", "disable"):
                ssl_explicitly_disabled = True
            continue
        if k_lower in _UNSUPPORTED_ASYNCPG_PARAMS:
            continue
        kept_params.append((key, val))

    if not ssl_explicitly_disabled and host.endswith("neon.tech"):
        ssl_requested = True

    clean_url = urlunparse(parsed._replace(query=urlencode(kept_params)))
    connect_args = {"ssl": True} if ssl_requested else {}
    return clean_url, connect_args


RAW_DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql+asyncpg://flashgate:flashgate@localhost:5432/flashgate",
)
DATABASE_URL, DB_CONNECT_ARGS = normalize_database_url(RAW_DATABASE_URL)

_effective_connect_args = dict(DB_CONNECT_ARGS)
if DATABASE_URL.startswith("postgresql+asyncpg"):
    _effective_connect_args.setdefault("timeout", 15)

_engine_kwargs: dict = {
    "echo": False,
    "pool_pre_ping": True,
    "connect_args": _effective_connect_args,
}
if not DATABASE_URL.startswith("sqlite"):
    _engine_kwargs["pool_size"] = int(os.getenv("DB_POOL_SIZE", "4"))
    _engine_kwargs["max_overflow"] = int(os.getenv("DB_MAX_OVERFLOW", "6"))

engine = create_async_engine(DATABASE_URL, **_engine_kwargs)

AsyncSessionLocal = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


class Base(DeclarativeBase):
    pass


async def get_db():
    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()
