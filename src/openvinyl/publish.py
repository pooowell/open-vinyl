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

import time
from typing import Callable

import psycopg

from openvinyl import db

# MusicBrainz releases the API can reach: linked to a Discogs *vinyl* pressing, or used for cover matching.
MB_IDS = """(select x.mb_id from musicbrainz.discogs_xref x join catalog.pressing p on p.release_id = x.discogs_id
              where x.mb_entity = 'release' and x.discogs_entity = 'release'
             union select mb_release_id from cover.embedding)"""

# (table, select clause override or None for all non-generated columns, where clause or None)
TABLES: list[tuple[str, str | None, str | None]] = [
    ("ops.ingest_run", None, None),
    ("discogs.release", "id, title, master_id, is_main_release, country, released, genres, styles, data_quality, "
                        "dump_date, jsonb_strip_nulls(jsonb_build_object('notes', raw->'notes')) as raw", None),
    ("discogs.release_label", None, None),
    ("discogs.release_format", None, None),
    ("discogs.release_identifier", None, None),
    ("discogs.release_company", None, None),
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
    ("catalog.album", None, None),
    ("catalog.pressing", None, None),
    ("derived.rule", None, None),
    ("derived.rule_run", None, None),
    ("derived.runout_mark", None, None),
    ("derived.runout_mark_block", None, None),
    ("derived.pressing_value", None, None),
    ("wikidata.item", None, None),
    ("wikidata.claim", None, None),
    ("cover.embedding", None, None),
]

CHUNK = 1 << 20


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


def publish(target_url: str, only: list[str] | None = None, log: Callable[[str], None] = print) -> None:
    started = time.monotonic()
    with db.connect() as local, psycopg.connect(target_url) as target:
        applied = db.migrate(target)
        if applied:
            log(f"publish: applied migrations on target: {', '.join(applied)}")
        _xref_as_table(local, target, log)

        tables = [t for t in TABLES if not only or t[0] in only]
        names = ", ".join(t[0] for t in tables)
        # One truncate up front, so foreign keys between published tables are satisfied in load order.
        target.execute(f"truncate {names} cascade")
        target.commit()

        for table, select, where in tables:
            t0 = time.monotonic()
            schema, name = table.split(".")
            cols = _columns(target, table)
            index_defs = target.execute(
                """select i.indexname, i.indexdef from pg_indexes i
                     join pg_class c on c.relname = i.indexname and c.relnamespace = i.schemaname::regnamespace
                     join pg_index x on x.indexrelid = c.oid
                    where i.schemaname = %s and i.tablename = %s and not x.indisprimary and not x.indisunique""",
                (schema, name)).fetchall()
            for idx, _ in index_defs:
                target.execute(f'drop index "{schema}"."{idx}"')
            target.commit()

            col_list = ", ".join(f'"{c}"' for c in cols)
            query = f"select {select or col_list} from {table}" + (f" where {where}" if where else "")
            rows = 0
            with local.cursor() as src, target.cursor() as dst:
                with src.copy(f"copy ({query}) to stdout") as out, dst.copy(f"copy {table} ({col_list}) from stdin") as into:
                    for chunk in out:
                        # Copy the bytes: the chunk is a view into a buffer psycopg reuses, and over a
                        # slow link the write can still be queued when it's overwritten (seen as 0x00s).
                        into.write(bytes(chunk))
                rows = dst.rowcount
            target.commit()
            for _, ddl in index_defs:
                target.execute(ddl)
            target.execute(f"analyze {table}")
            target.commit()
            log(f"publish: {table:<34} {rows:>12,} rows  {len(index_defs)} indexes  {time.monotonic() - t0:7.1f}s")

        size = target.execute("select pg_size_pretty(pg_database_size(current_database()))").fetchone()[0]
    log(f"publish: done in {(time.monotonic() - started) / 60:.1f} min; target database is {size}")
