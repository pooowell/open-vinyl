"""Rebuild catalog.album and catalog.pressing from the loaded sources (see sql/build_catalog.sql)."""

from __future__ import annotations

import time
from datetime import date
from pathlib import Path
from typing import Callable

from openvinyl import db

BUILD_SQL = Path(__file__).parent / "sql" / "build_catalog.sql"


def build(log: Callable[[str], None] = print) -> dict:
    started = time.monotonic()
    with db.connect() as conn:
        run_id = conn.execute(
            "insert into ops.ingest_run (source, entity, dump_date, file_name) values ('catalog', 'album+pressing', %s, %s) returning id",
            (date.today(), BUILD_SQL.name),
        ).fetchone()[0]
        conn.commit()
        try:
            with conn.transaction():
                conn.execute("set local work_mem = '512MB'")
                # Statements run one at a time so progress is visible.
                for stmt in _statements(BUILD_SQL.read_text()):
                    t0 = time.monotonic()
                    cur = conn.execute(stmt)
                    first = " ".join(stmt.split()[:4])
                    log(f"catalog: {first:<45} {cur.rowcount if cur.rowcount >= 0 else '':>10}  {time.monotonic() - t0:6.1f}s")
            counts = conn.execute(
                "select (select count(*) from catalog.album), (select count(*) from catalog.pressing)").fetchone()
        except BaseException as e:
            conn.rollback()
            conn.execute("update ops.ingest_run set status='failed', finished_at=now(), error=%s where id=%s", (repr(e)[:2000], run_id))
            conn.commit()
            raise
        conn.execute("update ops.ingest_run set status='succeeded', finished_at=now(), records_seen=%s, records_kept=%s where id=%s",
                     (counts[1], counts[0], run_id))
        conn.commit()
    log(f"catalog: done. {counts[0]:,} albums, {counts[1]:,} pressings in {(time.monotonic() - started) / 60:.1f} min")
    return {"albums": counts[0], "pressings": counts[1]}


def _statements(sql: str) -> list[str]:
    """Split on semicolons at line ends, dropping comment-only chunks."""
    out, buf = [], []
    for line in sql.splitlines():
        if line.strip().startswith("--") and not buf:
            continue
        buf.append(line)
        if line.rstrip().endswith(";"):
            stmt = "\n".join(buf).strip()
            if stmt and not all(l.strip().startswith("--") or not l.strip() for l in buf):
                out.append(stmt)
            buf = []
    return out
