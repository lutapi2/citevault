from logging.config import fileConfig

from sqlalchemy import engine_from_config, pool

from alembic import context
from app.core.config import get_settings
from app.db.base import Base
from app.db.models import Document, DocumentChunk, Workspace  # noqa: F401

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def to_sync_database_url(url: str) -> str:
    """Normalize a PostgreSQL URL to use the synchronous psycopg driver for Alembic."""
    trimmed = url.strip()
    for prefix in ("postgresql+asyncpg://", "postgresql://", "postgres://"):
        if trimmed.startswith(prefix):
            return "postgresql+psycopg://" + trimmed[len(prefix) :]
    return trimmed


def get_database_url() -> str:
    """Resolve database URL from settings or alembic.ini."""
    settings = get_settings()
    if settings.database_url.strip():
        return to_sync_database_url(settings.database_url)
    url = config.get_main_option("sqlalchemy.url")
    if not url:
        raise RuntimeError("DATABASE_URL must be configured before running Alembic.")
    return to_sync_database_url(url)


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode."""
    context.configure(
        url=get_database_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations in 'online' mode."""
    configuration = config.get_section(config.config_ini_section, {})
    configuration["sqlalchemy.url"] = get_database_url()

    connectable = engine_from_config(
        configuration,
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )

    with connectable.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata)

        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
