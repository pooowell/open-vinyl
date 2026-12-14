"""Publish the serving subset of the catalog to the hosted database.

The local database holds everything the loaders and the catalog build need (~86 GB). The hosted
API reads far less, so `openvinyl publish --to <url>` copies only the tables the API queries,
filtered to the rows it can reach (~36 GB):

- discogs.release keeps only the raw JSON fields the API reads (notes); the rest stays local
- discogs.release_credit keeps only the lacquer-cut / mastered-by credits shown on a pressing
- MusicBrainz and Cover Art Archive rows are limited to releases linked to Discogs vinyl or used
  for cover matching
- musicbrainz.discogs_xref becomes a plain table (its source URL tables aren't published)

Accounts, keys, usage and contributions live only in the hosted database and are never touched.

Each table: truncate, drop secondary indexes, stream COPY from local to hosted, rebuild indexes,
analyze. The target schema comes from the same migrations (run first). Readers see empty tables
while a table loads, so refreshes should run in a quiet window; see docs/design.md.
"""

from __future__ import annotations

import os
import time
from typing import Callable

import psycopg

from openvinyl import db

# MusicBrainz releases the API can reach: linked to a Discogs *vinyl* pressing via URL xref or B1 barcode/catno rules.
MB_IDS = """(select x.mb_id from musicbrainz.discogs_xref x join catalog.pressing p on p.release_id = x.discogs_id
              where x.mb_entity = 'release' and x.discogs_entity = 'release'
             union
             select r.id from musicbrainz.release r join catalog.pressing p on p.mb_release = r.gid
              where p.mb_release is not null)"""
# Company roles shown on a pressing (api.py, GET /v1/pressings/{id}).
COMPANY_ROLES = ("'Pressed By','Mastered At','Lacquer Cut At','Manufactured By','Plated By','Made By',"
                 "'Printed By','Distributed By'")

# (table, select clause override or None for all non-generated columns, where clause or None)
TABLES: list[tuple[str, str | None, str | None]] = [
    ("ops.ingest_run", None, None),
    ("discogs.release", "id, title, master_id, is_main_release, country, released, genres, styles, data_quality, "
                        "dump_date, jsonb_strip_nulls(jsonb_build_object('notes', raw->'notes')) as raw", None),
    ("discogs.release_label", None, None),
    # Lookups need these first (search, barcode, ISRC); the big track and credit tables can come after.
    ("catalog.album", None, None),
    ("catalog.pressing", None, None),
    ("catalog.album_isrc", None, None),
    ("discogs.release_identifier", None, None),
    ("discogs.release_format", None, None),
    ("discogs.release_company", None, f"entity_type_name in ({COMPANY_ROLES})"),
    ("discogs.release_track", None, None),
    ("discogs.release_credit", None, "role ilike '%lacquer cut%' or role ilike '%mastered by%'"),
    ("musicbrainz.release_status", None, None),
    ("musicbrainz.release_packaging", None, None),
    ("musicbrainz.discogs_xref", None, None),
    ("musicbrainz.release", None, f"id in {MB_IDS}"),
    # One union (not OR'd subqueries) so Postgres can hash it; the OR form took 15+ minutes.
    ("musicbrainz.release_group", None,
     f"id in (select release_group from musicbrainz.release where id in {MB_IDS} "
     "union select rg.id from musicbrainz.release_group rg join catalog.album a on a.mb_release_group = rg.gid)"),
    ("cover_art_archive.art_type", None, None),
    ("cover_art_archive.cover_art", None, f"release in {MB_IDS}"),
    ("cover_art_archive.cover_art_type", None,
     f"id in (select id from cover_art_archive.cover_art where release in {MB_IDS})"),
    ("derived.rule", None, None),
    ("derived.rule_run", None, None),
    ("derived.runout_mark", None, None),
    ("derived.runout_mark_block", None, None),
    ("derived.pressing_value", None, None),
    ("wikidata.item", None, None),
    ("wikidata.claim", None, None),
    # cover.embedding is left out while /v1/identify is off on the hosted API; add it back to enable it.
]

CHUNK_ROWS = int(os.environ.get("OPENVINYL_PUBLISH_CHUNK_ROWS", "250000"))
RETRIES = 10


def _chunk_key(conn: psycopg.Connection, table: str) -> str:
    """First primary-key column, else the first column."""
    row = conn.execute(
        """select a.attname from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
            where i.indrelid = %s::regclass and i.indisprimary""", (table,)).fetchone()
    return row[0] if row else conn.execute(
        "select attname from pg_attribute where attrelid = %s::regclass and attnum = 1", (table,)).fetchone()[0]


def _copy_in_chunks(target_url: str, table: str, select: str, col_list: str, where: str | None,
                    log: Callable[[str], None], resume: bool = False) -> int:
    """Copy a table in key ranges of ~CHUNK_ROWS rows over persistent psycopg connections.

    Each chunk commits in its own transaction and reconnects automatically on transient TLS/network
    errors, avoiding thousands of psql subprocess forks while remaining crash-resumable.
    """
    with db.connect() as local:
        key = _chunk_key(local, table)
        filt = f"where {where}" if where else ""
        raw_bounds = [r[0] for r in local.execute(
            f"""select k from (select "{key}" as k, row_number() over (order by "{key}") as rn
                                 from {table} {filt}) s where rn % {CHUNK_ROWS} = 1""").fetchall()]
        # Deduplicate strictly increasing boundaries so multi-row keys (e.g. release_id on release_track)
        # never overlap across adjacent chunks.
        bounds = sorted(set(raw_bounds))
    if not bounds:
        return 0
    total = 0
    local_conn = db.connect()
    target_conn = psycopg.connect(target_url)
    try:
        for i, lo in enumerate(bounds):
            hi = bounds[i + 1] if i + 1 < len(bounds) else None
            rng = f'"{key}" >= {_lit(lo)}' + (f' and "{key}" < {_lit(hi)}' if hi is not None else "")
            query = f"select {select} from {table} where {rng}" + (f" and ({where})" if where else "")
            if resume:
                done = target_conn.execute(f"select count(*) from {table} where {rng}").fetchone()[0]
                if done:
                    total += done
                    continue
            for attempt in range(1, RETRIES + 1):
                try:
                    total += _stream_copy(local_conn, target_conn, f"copy ({query}) to stdout",
                                          f"copy {table} ({col_list}) from stdin")
                    break
                except (psycopg.Error, OSError, RuntimeError) as e:
                    try:
                        target_conn.rollback()
                    except Exception:
                        pass
                    if attempt == RETRIES:
                        raise
                    log(f"publish: {table} chunk {i + 1}/{len(bounds)} failed ({str(e)[:100]}); retry {attempt}")
                    time.sleep(min(30, 2 * attempt))
                    for conn_name in ("local", "target"):
                        try:
                            if conn_name == "local":
                                local_conn.close()
                                local_conn = db.connect()
                            else:
                                target_conn.close()
                                target_conn = psycopg.connect(target_url)
                        except Exception:
                            if conn_name == "local":
                                local_conn = db.connect()
                            else:
                                target_conn = psycopg.connect(target_url)
            if (i + 1) % 5 == 0 or i + 1 == len(bounds):
                log(f"publish:   {table} {i + 1}/{len(bounds)} chunks, {total:,} rows")
    finally:
        for c in (local_conn, target_conn):
            try:
                c.close()
            except Exception:
                pass
    return total


def _lit(v: object) -> str:
    """SQL literal for a chunk boundary (ints and text keys)."""
    if isinstance(v, int):
        return str(v)
    return "'" + str(v).replace("'", "''") + "'"


def _stream_copy(local: psycopg.Connection, target: psycopg.Connection, copy_out: str, copy_in: str) -> int:
    """Stream COPY TO STDOUT directly into COPY FROM STDIN over psycopg connections."""
    with local.cursor() as lcur, target.cursor() as tcur:
        with lcur.copy(copy_out) as src, tcur.copy(copy_in) as dst:
            while data := src.read():
                dst.write(data)
        rows = tcur.rowcount
    target.commit()
    return rows if rows is not None and rows >= 0 else 0


def _columns(conn: psycopg.Connection, table: str) -> list[str]:
    schema, name = table.split(".")
    rows = conn.execute(
        """select a.attname from pg_attribute a
            where a.attrelid = %s::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
            order by a.attnum""", (table,)).fetchall()
    return [r[0] for r in rows]


def _xref_as_table(local: psycopg.Connection, target: psycopg.Connection, log: Callable[[str], None]) -> None:
    """On the target, replace the materialized view with a table of the same shape and indexes."""
    kind = target.execute("select relkind from pg_class where oid = 'musicbrainz.discogs_xref'::regclass").fetchone()[0]
    if kind != "m":
        return
    cols = local.execute(
        """select a.attname, format_type(a.atttypid, a.atttypmod) from pg_attribute a
            where a.attrelid = 'musicbrainz.discogs_xref'::regclass and a.attnum > 0 and not a.attisdropped
            order by a.attnum""").fetchall()
    indexes = [r[0] for r in local.execute(
        "select indexdef from pg_indexes where schemaname = 'musicbrainz' and tablename = 'discogs_xref'").fetchall()]
    target.execute("drop materialized view musicbrainz.discogs_xref")
    target.execute("create table musicbrainz.discogs_xref (" + ", ".join(f'"{c}" {t}' for c, t in cols) + ")")
    for ddl in indexes:
        target.execute(ddl)
    target.commit()
    log("publish: musicbrainz.discogs_xref is a table on the target (its source URL tables aren't published)")


def _ensure_index_journal(target: psycopg.Connection) -> None:
    """Persist dropped index DDLs on the target DB so a crash mid-copy never loses secondary indexes."""
    target.execute(
        """create table if not exists ops.publish_dropped_indexes (
               schema_name text not null,
               table_name  text not null,
               index_name  text not null,
               indexdef    text not null,
               dropped_at  timestamptz not null default now(),
               primary key (schema_name, index_name)
           )"""
    )
    target.commit()


def _create_index_if_not_exists(ddl: str) -> str:
    """Make a pg_indexes indexdef idempotent across crash recovery."""
    if "if not exists" in ddl.lower():
        return ddl
    return ddl.replace("CREATE INDEX ", "CREATE INDEX IF NOT EXISTS ", 1).replace(
        "CREATE UNIQUE INDEX ", "CREATE UNIQUE INDEX IF NOT EXISTS ", 1
    )


def publish(target_url: str, only: list[str] | None = None, log: Callable[[str], None] = print,
            resume: bool = False) -> None:
    """resume=True keeps what's on the target and skips key ranges already loaded."""
    started = time.monotonic()
    with db.connect() as local, psycopg.connect(target_url) as target:
        applied = db.migrate(target)
        if applied:
            log(f"publish: applied migrations on target: {', '.join(applied)}")
        _ensure_index_journal(target)
        _xref_as_table(local, target, log)

        tables = [t for t in TABLES if not only or t[0] in only]
        names = ", ".join(t[0] for t in tables)
        # One truncate up front, so foreign keys between published tables are satisfied in load order.
        if not resume:
            target.execute(f"truncate {names} cascade")
            target.commit()

        target.close()  # tables can take an hour each; use fresh connections instead of one idle one

        for table, select, where in tables:
            t0 = time.monotonic()
            schema, name = table.split(".")
            with psycopg.connect(target_url) as t:
                cols = _columns(t, table)
                index_defs = t.execute(
                    """select i.indexname, i.indexdef from pg_indexes i
                         join pg_class c on c.relname = i.indexname and c.relnamespace = i.schemaname::regnamespace
                         join pg_index x on x.indexrelid = c.oid
                        where i.schemaname = %s and i.tablename = %s and not x.indisprimary and not x.indisunique""",
                    (schema, name)).fetchall()
                for idx, ddl in index_defs:
                    t.execute(
                        """insert into ops.publish_dropped_indexes (schema_name, table_name, index_name, indexdef)
                           values (%s, %s, %s, %s)
                           on conflict (schema_name, index_name) do update set indexdef = excluded.indexdef, dropped_at = now()""",
                        (schema, name, idx, ddl),
                    )
                    t.execute(f'drop index if exists "{schema}"."{idx}"')
                t.commit()

            col_list = ", ".join(f'"{c}"' for c in cols)
            rows = _copy_in_chunks(target_url, table, select or col_list, col_list, where, log, resume)

            with psycopg.connect(target_url) as t:
                # Boost index build memory when allowed by the host (speeds up GIN/BTree builds 3-5x).
                try:
                    t.execute("set maintenance_work_mem = '512MB'")
                except psycopg.Error:
                    t.rollback()
                # Rebuild every index we dropped now OR in an earlier crashed publish attempt.
                to_rebuild = t.execute(
                    """select index_name, indexdef from ops.publish_dropped_indexes
                        where schema_name = %s and table_name = %s order by index_name""",
                    (schema, name),
                ).fetchall()
                for idx, ddl in to_rebuild:
                    t.execute(_create_index_if_not_exists(ddl))
                    t.execute(
                        "delete from ops.publish_dropped_indexes where schema_name = %s and index_name = %s",
                        (schema, idx),
                    )
                    t.commit()
                t.execute(f"analyze {table}")
                t.commit()
            log(f"publish: {table:<34} {rows:>12,} rows  {len(to_rebuild)} indexes  {time.monotonic() - t0:7.1f}s")

    with psycopg.connect(target_url) as t:
        size = t.execute("select pg_size_pretty(pg_database_size(current_database()))").fetchone()[0]
    log(f"publish: done in {(time.monotonic() - started) / 60:.1f} min; target database is {size}")
