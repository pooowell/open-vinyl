"""Database connection and a minimal migration runner.

Migrations are plain numbered SQL files in db/migrations. Each one runs once,
inside its own transaction, and is recorded in ops.schema_migrations.
"""

import os
from pathlib import Path

import psycopg

DEFAULT_URL = "postgresql://localhost/openvinyl"
MIGRATIONS_DIR = Path(__file__).resolve().parents[2] / "db" / "migrations"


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
