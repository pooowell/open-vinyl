"""Database connection and a minimal migration runner.

Migrations are plain numbered SQL files in db/migrations. Each one runs once,
inside its own transaction, and is recorded in ops.schema_migrations.
"""

from contextlib import contextmanager
import os
from pathlib import Path
from typing import Any, Iterator

import psycopg
from psycopg_pool import ConnectionPool

DEFAULT_URL = "postgresql://localhost/openvinyl"
MIGRATIONS_DIR = Path(__file__).resolve().parents[2] / "db" / "migrations"

_pool: ConnectionPool | None = None


def database_url() -> str:
    """DATABASE_URL from the environment, else from .env at the repo root, else the default."""
    if url := os.environ.get("DATABASE_URL"):
        return url
    env_file = MIGRATIONS_DIR.parents[1] / ".env"
    if env_file.exists():
        for line in env_file.read_text().splitlines():
            key, _, value = line.strip().partition("=")
            if key == "DATABASE_URL" and value:
                return value.strip().strip('"').strip("'")
    return DEFAULT_URL


def direct_database_url() -> str:
    """Direct (unpooled) URL for DDL migrations and bulk publish when using PgBouncer/Neon."""
    if url := os.environ.get("DATABASE_URL_UNPOOLED"):
        return url
    return database_url()


def _is_pooled_url(url: str) -> bool:
    if os.environ.get("OPENVINYL_DISABLE_PREPARE", "").lower() in ("1", "true", "yes"):
        return True
    return "-pooler." in url or "pooler." in url


def _connect_kwargs(url: str, extra: dict[str, Any] | None = None) -> dict[str, Any]:
    kwargs: dict[str, Any] = dict(extra or {})
    # PgBouncer in transaction pooling mode (e.g. Neon pooled endpoints) requires disabling
    # psycopg3's client-side prepared statements to avoid InvalidSqlStatementName errors.
    if _is_pooled_url(url):
        kwargs.setdefault("prepare_threshold", None)
    return kwargs


def connect() -> psycopg.Connection:
    url = database_url()
    return psycopg.connect(url, **_connect_kwargs(url))


def open_pool(min_size: int | None = None, max_size: int | None = None) -> ConnectionPool:
    """Initialize the shared connection pool for the HTTP API."""
    global _pool
    if _pool is not None and not _pool.closed:
        return _pool
    on_vercel = bool(os.environ.get("VERCEL"))
    default_min = "0" if on_vercel else "2"
    default_max = "5" if on_vercel else "20"
    lo = int(os.environ.get("OPENVINYL_POOL_MIN", default_min)) if min_size is None else min_size
    hi = int(os.environ.get("OPENVINYL_POOL_MAX", default_max)) if max_size is None else max_size
    url = database_url()
    connect_timeout = int(os.environ.get("OPENVINYL_DB_CONNECT_TIMEOUT", "5"))
    stmt_timeout_ms = int(os.environ.get("OPENVINYL_DB_STATEMENT_TIMEOUT_MS", "10000"))
    acquire_timeout = float(os.environ.get("OPENVINYL_POOL_TIMEOUT", "10.0"))
    pool_kwargs: dict[str, Any] = {
        "min_size": lo,
        "max_size": hi,
        "timeout": acquire_timeout,
        "check": ConnectionPool.check_connection,
        "open": True,
    }
    if on_vercel:
        # Release idle connections promptly so serverless Postgres (Neon) can scale to zero.
        pool_kwargs["max_idle"] = 60.0
    extra_conn: dict[str, Any] = {"connect_timeout": connect_timeout}
    # Neon/PgBouncer transaction-pooled endpoints reject startup `options` parameters
    # (e.g. `unsupported startup parameter: statement_timeout`), which causes every
    # pool connect attempt to fail until PoolTimeout. Only set startup statement_timeout
    # on direct (non-pooled) connections.
    if stmt_timeout_ms > 0 and not _is_pooled_url(url) and not on_vercel:
        extra_conn["options"] = f"-c statement_timeout={stmt_timeout_ms}"
    conn_kwargs = _connect_kwargs(url, extra_conn)
    if conn_kwargs:
        pool_kwargs["kwargs"] = conn_kwargs
    _pool = ConnectionPool(url, **pool_kwargs)
    return _pool


def close_pool() -> None:
    """Close the shared connection pool cleanly on process shutdown."""
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


@contextmanager
def connection(row_factory: Any = None) -> Iterator[psycopg.Connection]:
    """Borrow a pooled connection when the API pool is open, else open a direct connection."""
    if _pool is not None and not _pool.closed:
        with _pool.connection() as conn:
            prev = conn.row_factory
            if row_factory is not None:
                conn.row_factory = row_factory
            try:
                yield conn
            finally:
                conn.row_factory = prev
        return
    url = database_url()
    extra = {"row_factory": row_factory} if row_factory is not None else None
    with psycopg.connect(url, **_connect_kwargs(url, extra)) as conn:
        yield conn


def applied_versions(conn: psycopg.Connection) -> set[str]:
    conn.execute("create schema if not exists ops")
    conn.execute(
        """create table if not exists ops.schema_migrations (
               version    text primary key,
               applied_at timestamptz not null default now()
           )"""
    )
    conn.commit()
    return {row[0] for row in conn.execute("select version from ops.schema_migrations")}


def pending_migrations(conn: psycopg.Connection) -> list[Path]:
    done = applied_versions(conn)
    return [p for p in sorted(MIGRATIONS_DIR.glob("*.sql")) if p.stem not in done]


def migrate(conn: psycopg.Connection) -> list[str]:
    applied = []
    for path in pending_migrations(conn):
        with conn.transaction():
            conn.execute(path.read_text())
            conn.execute("insert into ops.schema_migrations (version) values (%s)", (path.stem,))
        applied.append(path.stem)
    return applied
