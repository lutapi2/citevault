from collections.abc import AsyncIterator
from functools import lru_cache
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import Settings, get_settings


class DatabaseNotConfiguredError(RuntimeError):
    """Raised when a database operation is invoked without DATABASE_URL configured."""


def to_async_database_url(url: str) -> str:
    """Normalize a PostgreSQL URL to use the asyncpg driver for asyncio compatibility."""
    trimmed = url.strip()
    if not trimmed:
        raise DatabaseNotConfiguredError(
            "DATABASE_URL is not configured. Copy backend/.env.example to backend/.env "
            "and start PostgreSQL with `docker compose up -d`."
        )
    for prefix in ("postgresql+psycopg://", "postgresql://", "postgres://"):
        if trimmed.startswith(prefix):
            return "postgresql+asyncpg://" + trimmed[len(prefix) :]
    return trimmed


@lru_cache
def get_async_engine(database_url: str) -> AsyncEngine:
    """Create and cache an async SQLAlchemy engine for the given database URL."""
    async_url = to_async_database_url(database_url)
    return create_async_engine(
        async_url,
        pool_pre_ping=True,
    )


@lru_cache
def get_session_factory(database_url: str) -> async_sessionmaker[AsyncSession]:
    """Return a cached async session maker bound to the given database URL."""
    return async_sessionmaker(
        bind=get_async_engine(database_url),
        expire_on_commit=False,
        autoflush=False,
    )


async def get_db_session(
    settings: Annotated[Settings, Depends(get_settings)],
) -> AsyncIterator[AsyncSession]:
    """FastAPI dependency providing a scoped AsyncSession per request."""
    session_factory = get_session_factory(settings.database_url)
    async with session_factory() as session:
        yield session
