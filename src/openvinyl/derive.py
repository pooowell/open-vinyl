"""Derived fields: fill gaps from data we already have (see sql/derive.sql and migration 0009).

Every value records the rule that made it and the rule's confidence. Every build records each
rule's metrics in derived.rule_run, so a rule that gets worse after a new dump shows up there.
"""

from __future__ import annotations

import time
from datetime import date
from pathlib import Path
from typing import Callable

from openvinyl import db
from openvinyl.catalog import _statements

DERIVE_SQL = Path(__file__).parent / "sql" / "derive.sql"


def build(log: Callable[[str], None] = print) -> int:
    started = time.monotonic()
    with db.connect() as conn:
        run_id = conn.execute(
            "insert into ops.ingest_run (source, entity, dump_date, file_name) values ('derived', 'pressing_value', %s, %s) returning id",
            (date.today(), DERIVE_SQL.name),
        ).fetchone()[0]
        conn.commit()
        try:
            with conn.transaction():
                conn.execute("set local work_mem = '1GB'")
                for stmt in _statements(DERIVE_SQL.read_text().replace(":run_id", str(int(run_id)))):
                    t0 = time.monotonic()
                    cur = conn.execute(stmt)
                    first = " ".join(stmt.split()[:4])
                    log(f"derive: {first:<45} {cur.rowcount if cur.rowcount >= 0 else '':>10}  {time.monotonic() - t0:6.1f}s")
            total = conn.execute("select count(*) from derived.pressing_value").fetchone()[0]
        except BaseException as e:
            conn.rollback()
            conn.execute("update ops.ingest_run set status='failed', finished_at=now(), error=%s where id=%s", (repr(e)[:2000], run_id))
            conn.commit()
            raise
        conn.execute("update ops.ingest_run set status='succeeded', finished_at=now(), records_kept=%s where id=%s", (total, run_id))
        conn.commit()
    log(f"derive: done. {total:,} values in {(time.monotonic() - started) / 60:.1f} min")
    report(run_id, log)
    return run_id


def report(run_id: int | None = None, log: Callable[[str], None] = print) -> None:
    """Print each rule's metrics for a run (default: latest), with the change since the previous run."""
    with db.connect() as conn:
        if run_id is None:
            row = conn.execute("select max(run_id) from derived.rule_run").fetchone()
            run_id = row[0]
        if run_id is None:
            log("derive: no runs yet")
            return
        rows = conn.execute(
            """select r.rule_id, r.values_added, r.tested_on, r.precision, r.holdout_precision,
                      prev.values_added as prev_added, prev.holdout_precision as prev_holdout, prev.precision as prev_precision
                 from derived.rule_run r
                 left join lateral (select * from derived.rule_run p where p.rule_id = r.rule_id and p.run_id < r.run_id
                                     order by p.run_id desc limit 1) prev on true
                where r.run_id = %s order by r.rule_id""", (run_id,)).fetchall()
    pct = lambda v: f"{100 * v:5.1f}%" if v is not None else "   - "
    log(f"{'rule':<24}{'values':>10}{'change':>9}{'tested on':>11}{'precision':>11}{'holdout':>9}")
    for rule, added, tested, prec, hold, prev_added, prev_hold, prev_prec in rows:
        change = f"{added - prev_added:+,}" if prev_added is not None else "new"
        log(f"{rule:<24}{added:>10,}{change:>9}{tested or 0:>11,}{pct(prec):>11}{pct(hold):>9}")
