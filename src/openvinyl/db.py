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


def connect() -> psycopg.Connection:
    return psycopg.connect(database_url())


def open_pool(min_size: int | None = None, max_size: int | None = None) -> ConnectionPool:
    """Initialize the shared connection pool for the HTTP API."""
    global _pool
    if _pool is not None and not _pool.closed:
        return _pool
    lo = int(os.environ.get("OPENVINYL_POOL_MIN", "2")) if min_size is None else min_size
    hi = int(os.environ.get("OPENVINYL_POOL_MAX", "20")) if max_size is None else max_size
    _pool = ConnectionPool(database_url(), min_size=lo, max_size=hi, open=True)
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
    kwargs = {"row_factory": row_factory} if row_factory is not None else {}
    with psycopg.connect(database_url(), **kwargs) as conn:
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
