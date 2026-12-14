"""Load a MusicBrainz full export (subset of tables) into musicbrainz.* / cover_art_archive.*.

The export is a .tar.bz2 of plain files, one per table, already in Postgres
COPY text format. So there is no parsing: the tarball is streamed through a
bzip2 process and each wanted member is piped into `COPY ... FROM STDIN`.
Unwanted members (tracks, recordings, ...) are skipped, but still have to be
decompressed, so the decompressor sets the pace (lbzip2 is used if installed).

Like the Discogs loader, each tarball loads in ONE transaction (truncate, drop
secondary indexes, COPY, rebuild, analyze) and is logged in ops.ingest_run.
The table definitions in db/migrations/0003_musicbrainz.sql must match the
dump's SCHEMA_SEQUENCE; the loader checks that before touching anything.
"""

from __future__ import annotations

import shutil
import subprocess
import tarfile
import time
from datetime import date
from pathlib import Path
from typing import Callable

import psycopg

from openvinyl import db

DATA_DIR = Path(__file__).resolve().parents[2] / "data" / "musicbrainz"
SCHEMA_SEQUENCE = "31"
CHUNK = 1 << 20

PARTS = {
    "core": {
        "file": "mbdump.tar.bz2",
        "schema": "musicbrainz",
        "member_prefix": "mbdump/",
        "tables": [
            "area", "country_area", "iso_3166_1", "artist", "artist_credit", "artist_credit_name", "label",
            "release_group_primary_type", "release_status", "release_packaging", "medium_format",
            "release_group", "release", "release_label", "release_country", "release_unknown_country",
            "medium", "url", "link_type", "link",
            "l_release_url", "l_release_group_url", "l_artist_url", "l_label_url",
        ],
        "after": ["refresh materialized view musicbrainz.discogs_xref", "analyze musicbrainz.discogs_xref"],
    },
    "tracks": {
        # Same tarball as core, loaded separately because it's the bulk of the rows.
        "file": "mbdump.tar.bz2",
        "schema": "musicbrainz",
        "member_prefix": "mbdump/",
        "tables": ["recording", "track", "isrc"],
        "after": [],
    },
    "cover-art": {
        "file": "mbdump-cover-art-archive.tar.bz2",
        "schema": "cover_art_archive",
        "member_prefix": "mbdump/cover_art_archive.",
        "tables": ["art_type", "image_type", "cover_art", "cover_art_type", "release_group_cover_art"],
        "after": [],
    },
}


def _decompressor(path: Path) -> list[str]:
    if shutil.which("lbzip2"):
        return ["lbzip2", "-dc", str(path)]
    return ["bzip2", "-dc", str(path)]


def _copy_columns(conn: psycopg.Connection, schema: str, table: str) -> str:
    """Columns in table order, minus our generated ones (the dump doesn't have them)."""
    cols = conn.execute(
        """select column_name from information_schema.columns
            where table_schema = %s and table_name = %s and is_generated = 'NEVER'
            order by ordinal_position""",
        (schema, table),
    ).fetchall()
    return ", ".join(f'"{c}"' for (c,) in cols)


def load(part: str, export: str, log: Callable[[str], None] = print) -> dict:
    spec = PARTS[part]
    schema, tables = spec["schema"], spec["tables"]
    path = DATA_DIR / export / spec["file"]
    if not path.exists():
        raise FileNotFoundError(
            f"{path} not found. Download it from https://data.metabrainz.org/pub/musicbrainz/data/fullexport/{export}/"
        )
    dump = date(int(export[:4]), int(export[4:6]), int(export[6:8]))
    wanted = {spec["member_prefix"] + t: t for t in tables}

    with db.connect() as conn:
        run_id = conn.execute(
            "insert into ops.ingest_run (source, entity, dump_date, file_name) values ('musicbrainz', %s, %s, %s) returning id",
            (part, dump, f"{export}/{path.name}"),
        ).fetchone()[0]
        conn.commit()

        started = time.monotonic()
        loaded: dict[str, int] = {}
        proc = subprocess.Popen(_decompressor(path), stdout=subprocess.PIPE)
        try:
            with conn.transaction():
                full = [f"{schema}.{t}" for t in tables]
                conn.execute("truncate " + ", ".join(full))
                index_defs = conn.execute(
                    """select i.schemaname, i.indexname, i.indexdef
                         from pg_indexes i
                         join pg_class c on c.relname = i.indexname and c.relnamespace = i.schemaname::regnamespace
                         join pg_index x on x.indexrelid = c.oid
                        where i.schemaname = %s and i.tablename = any(%s) and not x.indisprimary""",
                    (schema, tables),
                ).fetchall()
                for s, name, _ in index_defs:
                    conn.execute(f'drop index "{s}"."{name}"')

                with tarfile.open(fileobj=proc.stdout, mode="r|") as tar:
                    for member in tar:
                        if member.name == "SCHEMA_SEQUENCE":
                            seq = tar.extractfile(member).read().decode().strip()
                            if seq != SCHEMA_SEQUENCE:
                                raise RuntimeError(
                                    f"dump is schema sequence {seq}, tables are {SCHEMA_SEQUENCE}: regenerate 0003"
                                )
                            continue
                        table = wanted.get(member.name)
                        if table is None:
                            continue
                        t0 = time.monotonic()
                        src = tar.extractfile(member)
                        cols = _copy_columns(conn, schema, table)
                        with conn.cursor() as cur:
                            with cur.copy(f"copy {schema}.{table} ({cols}) from stdin") as copy:
                                while chunk := src.read(CHUNK):
                                    copy.write(chunk)
                            loaded[table] = cur.rowcount
                        log(f"{part}: {table:<28} {loaded[table]:>12,} rows  {time.monotonic() - t0:6.1f}s")

                missing = [t for t in tables if t not in loaded]
                if missing:
                    raise RuntimeError(f"not found in {path.name}: {', '.join(missing)}")

                log(f"{part}: rebuilding {len(index_defs)} indexes…")
                for _, _, indexdef in index_defs:
                    conn.execute(indexdef)
                for t in full:
                    conn.execute(f"analyze {t}")
                for stmt in spec["after"]:
                    log(f"{part}: {stmt}")
                    conn.execute(stmt)
        except BaseException as e:
            proc.kill()
            conn.rollback()
            conn.execute(
                "update ops.ingest_run set status='failed', finished_at=now(), records_kept=%s, error=%s where id=%s",
                (sum(loaded.values()), repr(e)[:2000], run_id),
            )
            conn.commit()
            raise
        finally:
            proc.wait()
        total = sum(loaded.values())
        conn.execute(
            "update ops.ingest_run set status='succeeded', finished_at=now(), records_seen=%s, records_kept=%s where id=%s",
            (total, total, run_id),
        )
        conn.commit()
    elapsed = time.monotonic() - started
    log(f"{part}: done. {total:,} rows in {len(loaded)} tables, {elapsed / 60:.1f} min")
    return {"run_id": run_id, "rows": loaded, "seconds": elapsed}


def main_ingest(part: str, export: str) -> int:
    parts = list(PARTS) if part == "all" else [part]
    for p in parts:
        load(p, export, log=lambda m: print(m, flush=True))
    return 0
