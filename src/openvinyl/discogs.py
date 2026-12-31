"""Load a Discogs monthly dump file into the discogs.* tables.

The dump files are gzipped XML, up to ~60 GB uncompressed, so they are
stream-parsed: one record at a time, constant memory. Each load:

  1. records an ops.ingest_run row (committed right away, so failures show up)
  2. in ONE transaction: empties the entity's tables, drops their secondary
     indexes, bulk-loads with COPY, rebuilds the indexes
  3. marks the run succeeded or failed

A failed load rolls back completely, so the previous data stays in place.

Which fields are stored where is defined by `DROP_FIELDS` below:
Core/Keep fields map to columns below; Drop fields are removed from `raw`.
"""

from __future__ import annotations

import gzip
import json
import sys
import time
import xml.etree.ElementTree as ET
from datetime import date
from pathlib import Path
from typing import Callable, Iterator

import psycopg

from openvinyl import db

REPO = Path(__file__).resolve().parents[2]
DATA_DIR = REPO / "data"

# Fields stripped from raw jsonb during monthly Discogs XML ingest (originally docs/field-decisions.json).
DROP_FIELDS: dict[str, tuple[str, ...]] = {
    "artists": (),
    "labels": ("contactinfo",),
    "masters": (
        "videos/video@duration",
        "videos/video@src",
        "videos/video@embed",
        "videos/video/title",
        "videos/video/description",
    ),
    "releases": (
        "companies/company/entity_type",
        "videos/video/title",
        "videos/video@src",
        "videos/video@duration",
        "videos/video@embed",
        "videos/video/description",
        "companies/company/catno",
    ),
}

VINYL_FORMATS = {"Vinyl"}  # keep a release if ANY of its formats is in this set
BATCH = 5000

# XML containers whose children are a list of same-tag items.
LIST_CONTAINERS = {
    "artists", "labels", "formats", "identifiers", "tracklist", "genres", "styles", "videos",
    "extraartists", "companies", "series", "descriptions", "sub_tracks", "namevariations",
    "aliases", "members", "groups", "urls", "sublabels",
}


# --------------------------------------------------------------------------- XML -> dict

def clean(s: str | None) -> str | None:
    if s is None:
        return None
    s = s.replace("\x00", "").strip()
    return s or None


def to_obj(el: ET.Element):
    """Convert an element to plain JSON. Attributes become '@name' keys."""
    attrs = {f"@{k}": clean(v) for k, v in el.attrib.items() if clean(v) is not None}
    children = list(el)
    text = clean(el.text)
    if not children and not attrs:
        return text
    obj: dict = dict(attrs)
    for child in children:
        if child.tag in LIST_CONTAINERS:
            obj[child.tag] = [to_obj(c) for c in child]
        else:
            obj[child.tag] = to_obj(child)
    if text is not None:
        obj["#text"] = text
    return obj


def drop_paths(entity: str) -> list[list[str]]:
    """Field paths marked Drop, split into steps. 'videos/video@src' -> ['videos', 'video', '@src']."""
    if entity not in DROP_FIELDS:
        raise KeyError(f"unknown Discogs entity: {entity}")
    out = []
    for path in DROP_FIELDS[entity]:
        steps = []
        for seg in path.split("/"):
            name, _, attr = seg.partition("@")
            steps.append(name)
            if attr:
                steps.append("@" + attr)
        out.append(steps)
    return out


def _remove(node, steps: list[str]) -> None:
    if not steps or node is None:
        return
    if isinstance(node, list):
        for item in node:
            _remove(item, steps)
        return
    if not isinstance(node, dict):
        return
    key, rest = steps[0], steps[1:]
    if key not in node:
        return
    if not rest:
        del node[key]
    elif isinstance(node[key], list):
        # list container: items are the next step's tag ('companies' -> each 'company')
        item_rest = rest[1:]
        if item_rest:
            _remove(node[key], item_rest)
        else:
            del node[key]
    else:
        _remove(node[key], rest)


def _prune(node):
    """Remove empty dicts/lists left behind after dropping fields."""
    if isinstance(node, dict):
        for k in list(node):
            node[k] = _prune(node[k])
            if node[k] in ({}, [], None):
                del node[k]
    elif isinstance(node, list):
        node[:] = [x for x in (_prune(v) for v in node) if x not in ({}, [], None)]
    return node


def strip_dropped(obj: dict, drops: list[list[str]]) -> dict:
    for steps in drops:
        _remove(obj, steps)
    return _prune(obj)


def to_int(v) -> int | None:
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


def text_of(v) -> str | None:
    if isinstance(v, dict):
        return v.get("#text")
    return v


def as_list(v) -> list:
    return v if isinstance(v, list) else []


def iter_records(path: Path, tag: str) -> Iterator[ET.Element]:
    """Yield top-level records; clear them from the tree so memory stays flat."""
    with gzip.open(path, "rb") as f:
        context = ET.iterparse(f, events=("start", "end"))
        _, root = next(context)
        depth = 1
        for event, el in context:
            if event == "start":
                depth += 1
                continue
            depth -= 1
            if depth == 1 and el.tag == tag:
                yield el
                root.clear()


# --------------------------------------------------------------------------- row builders
# Each builder takes the record dict and returns {table: [rows]} or None to skip.

def release_rows(r: dict, dump: date) -> dict[str, list[tuple]] | None:
    formats = as_list(r.get("formats"))
    if not any(isinstance(f, dict) and f.get("@name") in VINYL_FORMATS for f in formats):
        return None
    rid = int(r["@id"])
    master = r.get("master_id")
    master_id = to_int(text_of(master)) or None  # the dump writes 0 for "no master"
    out = {
        "release": [(
            rid, clean(r.get("title")) or "", master_id,
            (master.get("@is_main_release") == "true") if master_id and isinstance(master, dict) else None,
            clean(r.get("country")), clean(r.get("released")),
            [g for g in as_list(r.get("genres")) if g], [s for s in as_list(r.get("styles")) if s],
            clean(r.get("data_quality")), dump, json.dumps(r, ensure_ascii=False),
        )],
        "release_artist": [], "release_label": [], "release_format": [], "release_identifier": [],
        "release_track": [], "release_credit": [], "release_company": [],
    }
    for i, a in enumerate(as_list(r.get("artists"))):
        if isinstance(a, dict) and a.get("name"):
            out["release_artist"].append((rid, i, to_int(a.get("id")), a["name"], a.get("anv"), a.get("join")))
    for i, lab in enumerate(as_list(r.get("labels"))):
        if isinstance(lab, dict) and lab.get("@name"):
            out["release_label"].append((rid, i, to_int(lab.get("@id")), lab["@name"], lab.get("@catno")))
    for i, f in enumerate(formats):
        if isinstance(f, dict) and f.get("@name"):
            descs = [d for d in as_list(f.get("descriptions")) if isinstance(d, str)]
            out["release_format"].append((rid, i, f["@name"], to_int(f.get("@qty")), f.get("@text"), descs))
    for i, ident in enumerate(as_list(r.get("identifiers"))):
        if isinstance(ident, dict) and ident.get("@type"):
            out["release_identifier"].append((rid, i, ident["@type"], ident.get("@value"), ident.get("@description")))
    for i, t in enumerate(as_list(r.get("tracklist"))):
        if isinstance(t, dict):
            out["release_track"].append((rid, i, t.get("position"), t.get("title"), t.get("duration")))
    for i, c in enumerate(as_list(r.get("extraartists"))):
        if isinstance(c, dict) and c.get("name"):
            out["release_credit"].append((rid, i, to_int(c.get("id")), c["name"], c.get("role")))
    for i, c in enumerate(as_list(r.get("companies"))):
        if isinstance(c, dict) and c.get("name"):
            out["release_company"].append((rid, i, to_int(c.get("id")), c["name"], c.get("entity_type_name")))
    return out


def master_rows(m: dict, dump: date) -> dict[str, list[tuple]]:
    mid = int(m["@id"])
    year = to_int(m.get("year"))
    out = {
        "master": [(
            mid, clean(m.get("title")) or "", to_int(m.get("main_release")), year if year else None,
            [g for g in as_list(m.get("genres")) if g], [s for s in as_list(m.get("styles")) if s],
            clean(m.get("data_quality")), dump, json.dumps(m, ensure_ascii=False),
        )],
        "master_artist": [],
    }
    for i, a in enumerate(as_list(m.get("artists"))):
        if isinstance(a, dict) and a.get("name"):
            out["master_artist"].append((mid, i, to_int(a.get("id")), a["name"], a.get("anv"), a.get("join")))
    return out


def artist_rows(a: dict, dump: date) -> dict[str, list[tuple]] | None:
    aid = to_int(a.get("id"))
    if aid is None or not a.get("name"):
        return None
    out = {
        "artist": [(aid, a["name"], [u for u in as_list(a.get("urls")) if isinstance(u, str)],
                    clean(a.get("data_quality")), dump, json.dumps(a, ensure_ascii=False))],
        "artist_name_variation": [], "artist_alias": [],
    }
    for i, n in enumerate(as_list(a.get("namevariations"))):
        if isinstance(n, str):
            out["artist_name_variation"].append((aid, i, n))
    for i, n in enumerate(as_list(a.get("aliases"))):
        name = text_of(n)
        if name:
            out["artist_alias"].append((aid, i, to_int(n.get("@id")) if isinstance(n, dict) else None, name))
    return out


def label_rows(lab: dict, dump: date) -> dict[str, list[tuple]] | None:
    lid = to_int(lab.get("id"))
    if lid is None or not lab.get("name"):
        return None
    parent = lab.get("parentLabel")
    out = {
        "label": [(lid, lab["name"], to_int(parent.get("@id")) if isinstance(parent, dict) else None, text_of(parent),
                   [u for u in as_list(lab.get("urls")) if isinstance(u, str)],
                   clean(lab.get("data_quality")), dump, json.dumps(lab, ensure_ascii=False))],
        "label_sublabel": [],
    }
    for i, s in enumerate(as_list(lab.get("sublabels"))):
        name = text_of(s)
        if name:
            out["label_sublabel"].append((lid, i, to_int(s.get("@id")) if isinstance(s, dict) else None, name))
    return out


ENTITIES: dict[str, dict] = {
    "releases": {"tag": "release", "build": release_rows, "tables": {
        "release": "id, title, master_id, is_main_release, country, released, genres, styles, data_quality, dump_date, raw",
        "release_artist": "release_id, position, artist_id, name, anv, join_text",
        "release_label": "release_id, position, label_id, name, catno",
        "release_format": "release_id, position, name, qty, text, descriptions",
        "release_identifier": "release_id, position, type, value, description",
        "release_track": "release_id, position, side_pos, title, duration",
        "release_credit": "release_id, position, artist_id, name, role",
        "release_company": "release_id, position, company_id, name, entity_type_name",
    }},
    "masters": {"tag": "master", "build": master_rows, "tables": {
        "master": "id, title, main_release_id, year, genres, styles, data_quality, dump_date, raw",
        "master_artist": "master_id, position, artist_id, name, anv, join_text",
    }},
    "artists": {"tag": "artist", "build": artist_rows, "tables": {
        "artist": "id, name, urls, data_quality, dump_date, raw",
        "artist_name_variation": "artist_id, position, name",
        "artist_alias": "artist_id, position, alias_artist_id, name",
    }},
    "labels": {"tag": "label", "build": label_rows, "tables": {
        "label": "id, name, parent_label_id, parent_label_name, urls, data_quality, dump_date, raw",
        "label_sublabel": "label_id, position, sublabel_id, name",
    }},
}


# --------------------------------------------------------------------------- loading

def dump_file(entity: str, dump: date) -> Path:
    return DATA_DIR / f"discogs_{dump:%Y%m%d}_{entity}.xml.gz"


def _flush(conn: psycopg.Connection, tables: dict[str, str], buf: dict[str, list[tuple]]) -> None:
    with conn.cursor() as cur:
        for table, cols in tables.items():
            rows = buf[table]
            if not rows:
                continue
            with cur.copy(f"copy discogs.{table} ({cols}) from stdin") as copy:
                for row in rows:
                    copy.write_row(row)
            rows.clear()


def load(entity: str, dump: date, path: Path | None = None, limit: int | None = None,
         log: Callable[[str], None] = print) -> dict:
    spec = ENTITIES[entity]
    path = path or dump_file(entity, dump)
    if not path.exists():
        raise FileNotFoundError(f"{path} not found. Download it from https://data.discogs.com/ first.")
    drops = drop_paths(entity)
    tables = spec["tables"]
    names = list(tables)

    with db.connect() as conn:
        run_id = conn.execute(
            "insert into ops.ingest_run (source, entity, dump_date, file_name) values ('discogs', %s, %s, %s) returning id",
            (entity, dump, path.name),
        ).fetchone()[0]
        conn.commit()

        seen = kept = 0
        started = time.monotonic()
        try:
            with conn.transaction():
                # Empty the tables (children first) and drop secondary indexes for a fast bulk load.
                conn.execute("truncate " + ", ".join(f"discogs.{t}" for t in reversed(names)))
                index_defs = conn.execute(
                    """select i.schemaname, i.indexname, i.indexdef
                         from pg_indexes i
                         join pg_class c on c.relname = i.indexname and c.relnamespace = i.schemaname::regnamespace
                         join pg_index x on x.indexrelid = c.oid
                        where i.schemaname = 'discogs' and i.tablename = any(%s) and not x.indisprimary""",
                    (names,),
                ).fetchall()
                for schema, name, _ in index_defs:
                    conn.execute(f'drop index "{schema}"."{name}"')

                buf: dict[str, list[tuple]] = {t: [] for t in names}
                for el in iter_records(path, spec["tag"]):
                    seen += 1
                    obj = to_obj(el)
                    rows = spec["build"](strip_dropped(obj, drops), dump)
                    if rows:
                        kept += 1
                        for t, rs in rows.items():
                            buf[t].extend(rs)
                    if kept and kept % BATCH == 0 and rows:
                        _flush(conn, tables, buf)
                    if seen % 250_000 == 0:
                        rate = seen / (time.monotonic() - started)
                        log(f"{entity}: {seen:,} read, {kept:,} kept, {rate:,.0f} records/s")
                    if limit and kept >= limit:
                        break
                _flush(conn, tables, buf)

                log(f"{entity}: rebuilding {len(index_defs)} indexes…")
                for _, _, indexdef in index_defs:
                    conn.execute(indexdef)
                for t in names:
                    conn.execute(f"analyze discogs.{t}")
        except BaseException as e:
            conn.rollback()
            conn.execute(
                "update ops.ingest_run set status='failed', finished_at=now(), records_seen=%s, records_kept=%s, error=%s where id=%s",
                (seen, kept, repr(e)[:2000], run_id),
            )
            conn.commit()
            raise
        conn.execute(
            "update ops.ingest_run set status='succeeded', finished_at=now(), records_seen=%s, records_kept=%s where id=%s",
            (seen, kept, run_id),
        )
        conn.commit()
    elapsed = time.monotonic() - started
    log(f"{entity}: done. {seen:,} read, {kept:,} kept in {elapsed / 60:.1f} min")
    return {"run_id": run_id, "seen": seen, "kept": kept, "seconds": elapsed}


def main_ingest(entity: str, dump_str: str, file: str | None, limit: int | None) -> int:
    dump = date.fromisoformat(dump_str)
    entities = list(ENTITIES) if entity == "all" else [entity]
    for e in entities:
        load(e, dump, Path(file) if file else None, limit, log=lambda m: print(m, flush=True))
    return 0


if __name__ == "__main__":
    sys.exit(main_ingest(sys.argv[1], sys.argv[2], None, None))
