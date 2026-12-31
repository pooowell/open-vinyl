"""Zero-downtime blue/green publish of the serving catalog subset to the hosted database.

The local database holds everything the loaders and the catalog build need (~86 GB). The hosted
API reads far less, so `openvinyl publish` copies only the tables the API queries (~21 GB):

- discogs.release keeps only the raw JSON fields the API reads (notes); the rest stays local
- discogs.release_credit keeps only the lacquer-cut / mastered-by credits shown on a pressing
- MusicBrainz and Cover Art Archive rows are limited to releases linked to Discogs vinyl
- wikidata.claim / wikidata.item keep only P2206 pressing links read by /v1/pressings/{id}
  (album-level QIDs, Wikipedia URLs and genres are already materialized on catalog.album)
- musicbrainz.discogs_xref becomes a plain table (its source URL tables aren't published)

Accounts, keys, usage and contributions (`account.*`, `contrib.*`) live only in the hosted
database and are never touched.

Zero-downtime strategy (table-level blue/green swap inside existing schemas):
1. Stream each table into a sibling staging table `<table>__next` (no indexes yet, 250k chunks).
2. Build primary-key and secondary indexes + ANALYZE on `<table>__next` while live traffic reads
   the existing tables with zero interruption.
3. In ONE atomic transaction (<100ms): swap `live -> __old`, `__next -> live`, recreate any
   dependent views (`wikidata.xref`), and upsert `ops.ingest_run` so `/v1/health` flips atomically.
4. Drop all `__old` tables outside the swap transaction to immediately reclaim disk space.
"""

from __future__ import annotations

import os
import re
import secrets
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
    ("catalog.album_spotify_id", None, None),
    ("catalog.artist", None, None),
    ("catalog.label", None, None),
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
    # Only P2206 (pressing -> Wikidata QID) is queried at runtime by /v1/pressings/{id}; album-level
    # Wikidata fields are already materialized on catalog.album. Saves ~450 MB on hosted Postgres.
    ("wikidata.item", None, "qid in (select qid from wikidata.claim where property = 'P2206')"),
    ("wikidata.claim", None, "property = 'P2206'"),
    # cover.embedding is left out while /v1/identify is off on the hosted API; add it back to enable it.
]

# Critical tables that must be non-empty before the atomic swap is allowed to proceed.
REQUIRED_NON_EMPTY = {"catalog.album", "catalog.pressing", "catalog.album_isrc"}

CHUNK_ROWS = int(os.environ.get("OPENVINYL_PUBLISH_CHUNK_ROWS", "250000"))
RETRIES = 10

_BG_SUFFIX_RE = re.compile(r"_bg[0-9a-f]+$")


def _stage_index_name(orig: str, tag: str) -> str:
    """Derive a collision-free <=63-byte staging index name, stripping any previous `_bg<hex>` tag."""
    base = _BG_SUFFIX_RE.sub("", orig)
    suffix = f"_bg{tag}"
    return base[: 63 - len(suffix)] + suffix


def _create_index_if_not_exists(ddl: str) -> str:
    """Make a pg_indexes indexdef idempotent across crash recovery."""
    if "if not exists" in ddl.lower():
        return ddl
    return ddl.replace("CREATE INDEX ", "CREATE INDEX IF NOT EXISTS ", 1).replace(
        "CREATE UNIQUE INDEX ", "CREATE UNIQUE INDEX IF NOT EXISTS ", 1
    )


def _stage_index_ddl(indexdef: str, orig_index: str, schema: str, table: str, stage_table: str, tag: str) -> tuple[str, str]:
    """Rewrite a live table's `pg_indexes.indexdef` to target `schema.stage_table` with a fresh index name."""
    new_idx = _stage_index_name(orig_index, tag)
    ddl = _create_index_if_not_exists(indexdef)
    # Replace the index name token immediately after IF NOT EXISTS.
    ddl = re.sub(
        r"(CREATE\s+(?:UNIQUE\s+)?INDEX\s+IF\s+NOT\s+EXISTS\s+)(?:\"?" + re.escape(orig_index) + r"\"?)",
        rf'\1"{new_idx}"',
        ddl,
        count=1,
    )
    # Replace ON [schema.]table with ON "schema"."stage_table".
    ddl = re.sub(
        r"(\bON\s+)(?:\"?(?:" + re.escape(schema) + r")\"?\.)?(?:\"?" + re.escape(table) + r"\"?)\b",
        rf'\1"{schema}"."{stage_table}"',
        ddl,
        count=1,
    )
    return new_idx, ddl


def _chunk_key(conn: psycopg.Connection, table: str) -> str:
    """First primary-key column, else the first column."""
    row = conn.execute(
        """select a.attname from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
            where i.indrelid = %s::regclass and i.indisprimary""", (table,)).fetchone()
    return row[0] if row else conn.execute(
        "select attname from pg_attribute where attrelid = %s::regclass and attnum = 1", (table,)).fetchone()[0]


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


def _copy_in_chunks(
    target_url: str,
    src_table: str,
    dst_table: str,
    select: str,
    col_list: str,
    where: str | None,
    log: Callable[[str], None],
    resume: bool = False,
) -> int:
    """Copy `src_table` into `dst_table` in key ranges of ~CHUNK_ROWS over persistent psycopg connections."""
    with db.connect() as local:
        key = _chunk_key(local, src_table)
        filt = f"where {where}" if where else ""
        raw_bounds = [r[0] for r in local.execute(
            f"""select k from (select "{key}" as k, row_number() over (order by "{key}") as rn
                                 from {src_table} {filt}) s where rn % {CHUNK_ROWS} = 1""").fetchall()]
        # Deduplicate while preserving PostgreSQL's exact collation order for chunk range predicates.
        bounds = list(dict.fromkeys(raw_bounds))
    if not bounds:
        return 0
    total = 0
    local_conn = db.connect()
    target_conn = psycopg.connect(target_url)
    try:
        for i, lo in enumerate(bounds):
            hi = bounds[i + 1] if i + 1 < len(bounds) else None
            rng = f'"{key}" >= {_lit(lo)}' + (f' and "{key}" < {_lit(hi)}' if hi is not None else "")
            query = f"select {select} from {src_table} where {rng}" + (f" and ({where})" if where else "")
            if resume:
                done = target_conn.execute(f"select count(*) from {dst_table} where {rng}").fetchone()[0]
                if done:
                    total += done
                    continue
            for attempt in range(1, RETRIES + 1):
                try:
                    total += _stream_copy(
                        local_conn,
                        target_conn,
                        f"copy ({query}) to stdout",
                        f"copy {dst_table} ({col_list}) from stdin",
                    )
                    break
                except (psycopg.Error, OSError, RuntimeError) as e:
                    try:
                        target_conn.rollback()
                    except Exception:
                        pass
                    if attempt == RETRIES:
                        raise
                    log(f"publish: {src_table} chunk {i + 1}/{len(bounds)} failed ({str(e)[:100]}); retry {attempt}")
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
                log(f"publish:   {src_table} {i + 1}/{len(bounds)} chunks, {total:,} rows")
    finally:
        for c in (local_conn, target_conn):
            try:
                c.close()
            except Exception:
                pass
    return total


def _columns(conn: psycopg.Connection, table: str) -> list[str]:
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


def _sync_ingest_run(local: psycopg.Connection, target: psycopg.Connection) -> int:
    """Upsert `ops.ingest_run` in-place inside the atomic swap transaction so `/v1/health` flips atomically."""
    cols = _columns(target, "ops.ingest_run")
    col_list = ", ".join(f'"{c}"' for c in cols)
    rows = local.execute(f"select {col_list} from ops.ingest_run order by id").fetchall()
    if not rows:
        return 0
    placeholders = ", ".join(["%s"] * len(cols))
    updates = ", ".join(f'"{c}" = excluded."{c}"' for c in cols if c != "id")
    sql = f"insert into ops.ingest_run ({col_list}) values ({placeholders}) on conflict (id) do update set {updates}"
    with target.cursor() as cur:
        cur.executemany(sql, rows)
    return len(rows)


def _dependent_views(conn: psycopg.Connection, tables: list[str]) -> list[tuple[str, str, str]]:
    """Return `(schema, view_name, view_def)` for any views directly depending on swapped tables."""
    rows = conn.execute(
        """select distinct dep_ns.nspname, dep_view.relname, pg_get_viewdef(dep_view.oid, true)
             from pg_depend d
             join pg_rewrite r on d.objid = r.oid
             join pg_class dep_view on r.ev_class = dep_view.oid
             join pg_class src on d.refobjid = src.oid
             join pg_namespace dep_ns on dep_ns.oid = dep_view.relnamespace
             join pg_namespace src_ns on src_ns.oid = src.relnamespace
            where dep_view.relkind = 'v'
              and (src_ns.nspname || '.' || src.relname) = any(%s)""",
        (tables,),
    ).fetchall()
    return [(s, v, vd) for s, v, vd in rows]


def _stage_and_index_table(
    target_url: str,
    table: str,
    select: str | None,
    where: str | None,
    tag: str,
    resume: bool,
    log: Callable[[str], None],
) -> int:
    """Stage one table into `schema.table__next`, stream COPY, build all indexes, and ANALYZE."""
    t0 = time.monotonic()
    schema, name = table.split(".")
    stage_name = f"{name}__next"
    stage_fq = f'"{schema}"."{stage_name}"'

    with psycopg.connect(target_url) as t:
        cols = _columns(t, table)
        stage_exists = t.execute(
            "select to_regclass(%s) is not null", (f'"{schema}"."{stage_name}"',)
        ).fetchone()[0]
        if not resume or not stage_exists:
            t.execute(f"drop table if exists {stage_fq} cascade")
            t.execute(
                f'create table {stage_fq} (like "{schema}"."{name}" '
                f"including defaults including generated including storage)"
            )
            t.commit()

        # Snapshot all index definitions (PK + unique + secondary) from the live table.
        live_indexes = t.execute(
            """select i.indexname, i.indexdef, x.indisprimary
                 from pg_indexes i
                 join pg_class c on c.relname = i.indexname and c.relnamespace = i.schemaname::regnamespace
                 join pg_index x on x.indexrelid = c.oid
                where i.schemaname = %s and i.tablename = %s
                order by x.indisprimary desc, i.indexname""",
            (schema, name),
        ).fetchall()

    col_list = ", ".join(f'"{c}"' for c in cols)
    rows = _copy_in_chunks(target_url, table, stage_fq, select or col_list, col_list, where, log, resume)

    with psycopg.connect(target_url) as t:
        try:
            t.execute("set maintenance_work_mem = '512MB'")
        except psycopg.Error:
            t.rollback()
        has_pk = t.execute(
            "select exists(select 1 from pg_constraint where conrelid = %s::regclass and contype = 'p')",
            (stage_fq,),
        ).fetchone()[0]
        for idx_name, idx_def, is_pk in live_indexes:
            new_idx, ddl = _stage_index_ddl(idx_def, idx_name, schema, name, stage_name, tag)
            t.execute(ddl)
            if is_pk and not has_pk:
                t.execute(f'alter table {stage_fq} add primary key using index "{new_idx}"')
                has_pk = True
            t.commit()
        t.execute(f"analyze {stage_fq}")
        t.commit()

    log(f"publish: [staged] {table:<30} {rows:>12,} rows  {len(live_indexes)} indexes  {time.monotonic() - t0:7.1f}s")
    return rows


def publish(target_url: str, only: list[str] | None = None, log: Callable[[str], None] = print,
            resume: bool = False) -> None:
    """Zero-downtime blue/green publish. `resume=True` reuses existing `__next` staging tables."""
    started = time.monotonic()
    tag = secrets.token_hex(3)

    with db.connect() as local, psycopg.connect(target_url) as target:
        applied = db.migrate(target)
        if applied:
            log(f"publish: applied migrations on target: {', '.join(applied)}")
        _xref_as_table(local, target, log)
        # Clean up any leftover `__old` tables from an earlier interrupted drop before starting.
        all_tables = [t for t in TABLES if not only or t[0] in only]
        sync_runs = any(t[0] == "ops.ingest_run" for t in all_tables)
        stage_tables = [t for t in all_tables if t[0] != "ops.ingest_run"]
        for table, _, _ in stage_tables:
            schema, name = table.split(".")
            target.execute(f'drop table if exists "{schema}"."{name}__old" cascade')
        target.commit()

    # 1. Stage every table into `<table__next>` and build all indexes while live tables serve 100% of traffic.
    staged_counts: dict[str, int] = {}
    for table, select, where in stage_tables:
        staged_counts[table] = _stage_and_index_table(target_url, table, select, where, tag, resume, log)

    # 2. Pre-swap safety check: refuse to swap if any required core table staged empty.
    for req in REQUIRED_NON_EMPTY:
        if req in staged_counts and staged_counts[req] == 0:
            raise RuntimeError(f"publish aborted before swap: staged table {req}__next has 0 rows")

    # 3. Single atomic swap transaction (<100ms): live -> __old, __next -> live, views recreated, ops.ingest_run synced.
    swap_t0 = time.monotonic()
    table_names = [t[0] for t in stage_tables]
    for attempt in range(1, 6):
        try:
            with db.connect() as local, psycopg.connect(target_url) as target:
                views = _dependent_views(target, table_names)
                with target.transaction():
                    target.execute("set local lock_timeout = '10s'")
                    for vs, vn, _ in views:
                        target.execute(f'drop view if exists "{vs}"."{vn}"')
                    for table in table_names:
                        schema, name = table.split(".")
                        target.execute(f'alter table "{schema}"."{name}" rename to "{name}__old"')
                        target.execute(f'alter table "{schema}"."{name}__next" rename to "{name}"')
                    for vs, vn, vdef in views:
                        target.execute(f'create or replace view "{vs}"."{vn}" as {vdef}')
                    if sync_runs:
                        n_runs = _sync_ingest_run(local, target)
                        log(f"publish: synced {n_runs} ops.ingest_run rows inside atomic swap")
            break
        except psycopg.errors.LockNotAvailable:
            if attempt == 5:
                raise
            log(f"publish: swap lock contention; retrying ({attempt}/5)…")
            time.sleep(2 * attempt)
    log(f"publish: ATOMIC SWAP completed in {(time.monotonic() - swap_t0) * 1000:.0f}ms ({len(table_names)} tables)")

    # 4. Drop `__old` tables outside the swap transaction to reclaim Neon storage immediately.
    with psycopg.connect(target_url) as target:
        for table in reversed(table_names):
            schema, name = table.split(".")
            target.execute(f'drop table if exists "{schema}"."{name}__old" cascade')
            target.commit()
        size = target.execute("select pg_size_pretty(pg_database_size(current_database()))").fetchone()[0]
    log(f"publish: done in {(time.monotonic() - started) / 60:.1f} min; target database is {size} (0s downtime)")
