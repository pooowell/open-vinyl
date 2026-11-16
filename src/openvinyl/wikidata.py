"""Pull Wikidata items that have a Discogs ID, with selected statements (CC0).

Uses SPARQL against QLever (qlever.dev), a fast public Wikidata endpoint that
handles result sets of a few hundred thousand rows. One query per Discogs
entity kind for statements, one for labels and Wikipedia links. Each run
replaces the wikidata.* tables in one transaction, logged in ops.ingest_run.
"""

from __future__ import annotations

import csv
import http.client
import io
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date
from typing import Callable

from openvinyl import db

ENDPOINT = "https://qlever.dev/api/wikidata"
USER_AGENT = "open-vinyl/0.1 (open-source vinyl catalog)"

# Discogs ID property per kind, and the statements we keep for that kind.
KINDS = {
    "master":  ("P1954", ["P1954", "P436", "P31", "P175", "P264", "P577", "P136", "P495"]),
    "release": ("P2206", ["P2206", "P5813", "P436", "P31", "P175", "P264", "P577"]),
    "artist":  ("P1953", ["P1953", "P434", "P31", "P27", "P495", "P136", "P571", "P569", "P576"]),
    "label":   ("P1955", ["P1955", "P966", "P31", "P17", "P571", "P576", "P749"]),
}
# Property meanings, for reference: P31 instance of, P175 performer, P264 record label,
# P577 publication date, P136 genre, P495 country of origin, P27 citizenship, P17 country,
# P571 inception, P569 birth, P576 dissolved, P749 parent org; the rest are IDs (see 0006).

# Properties whose values are a small vocabulary of items worth labeling (types, genres, countries).
# Performer and record label values are left as QIDs; they resolve through our own xref.
LABELED = {"P31", "P136", "P495", "P27", "P17"}

PREFIXES = """PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX schema: <http://schema.org/>
"""


def _post(sparql: str) -> str:
    """POST a query and return the TSV body.

    This endpoint sometimes ends a chunked response without the final empty
    chunk, which Python reports as IncompleteRead even when every row arrived.
    We keep the partial body; callers verify completeness with a COUNT query.
    """
    data = urllib.parse.urlencode({"query": PREFIXES + sparql}).encode()
    req = urllib.request.Request(ENDPOINT, data=data, headers={
        "Accept": "text/tab-separated-values", "User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=600) as r:
        try:
            raw = r.read()
        except http.client.IncompleteRead as e:
            raw = e.partial
    text = raw.decode("utf-8", "replace")
    # drop a cut-off last line, if any
    return text if text.endswith("\n") else text[: text.rfind("\n") + 1]


def _query(sparql: str, expect: int | None = None) -> list[list[str]]:
    for attempt in range(4):
        try:
            text = _post(sparql)
            rows = list(csv.reader(io.StringIO(text), delimiter="\t", quoting=csv.QUOTE_NONE))[1:]
            if expect is not None and len(rows) != expect:
                raise ConnectionError(f"got {len(rows):,} rows, expected {expect:,}")
            return [[_term(v) for v in row] for row in rows]
        except urllib.error.HTTPError as e:
            if attempt == 3 or e.code not in (429, 500, 502, 503, 504):
                raise RuntimeError(f"QLever HTTP {e.code}: {e.msg}") from e
        except (TimeoutError, ConnectionError, OSError, http.client.HTTPException):
            if attempt == 3:
                raise
        time.sleep(30 * 2 ** attempt)  # 30s, 60s, 120s: it rate-limits heavy queries
    raise AssertionError("unreachable")


def _count(where: str) -> int:
    return int(_query(f"SELECT (COUNT(*) AS ?n) WHERE {{ {where} }}")[0][0])


PAGE = 25_000


def _select(select: str, where: str) -> list[list[str]]:
    """Run a SELECT in sorted pages, checking the total against a COUNT.

    Large single responses get cut off over HTTP/1.1, so results come back
    PAGE rows at a time, ordered for stable paging.
    """
    total = _count(where)
    rows: list[list[str]] = []
    for offset in range(0, total, PAGE):
        want = min(PAGE, total - offset)
        rows += _query(f"SELECT {select} WHERE {{ {where} }} ORDER BY {select} LIMIT {PAGE} OFFSET {offset}", expect=want)
    return rows


_LIT = re.compile(r'^"(.*)"(?:@[\w-]+|\^\^<[^>]+>)?$', re.S)


def _term(v: str) -> str | None:
    """SPARQL TSV term -> plain value: <…/entity/Q1> -> 'Q1', "x"@en -> 'x', dates -> 'YYYY-MM-DD'."""
    if v == "":
        return None
    if v.startswith("<") and v.endswith(">"):
        iri = v[1:-1]
        m = re.match(r"http://www\.wikidata\.org/(?:entity|prop/direct)/([PQ]\d+)$", iri)
        return m.group(1) if m else iri
    m = _LIT.match(v)
    if m:
        s = m.group(1).replace("\\t", "\t").replace("\\n", "\n").replace('\\"', '"').replace("\\\\", "\\")
        if re.match(r"^[+-]?\d{4,}-\d\d-\d\dT", s):
            s = s.lstrip("+")[:10]
        return s
    return v


def load(log: Callable[[str], None] = print) -> dict:
    today = date.today()
    items: dict[str, tuple] = {}
    claims: set[tuple] = set()
    started = time.monotonic()
    for kind, (prop, keep) in KINDS.items():
        n = 0
        # One query per property: the endpoint cuts off very large responses.
        for p in keep:
            label = p in LABELED
            where = f"""?item wdt:{prop} [] ; wdt:{p} ?v .
                  {'OPTIONAL { ?v rdfs:label ?vLabel . FILTER(LANG(?vLabel) = "en") }' if label else ""}"""
            rows = _select(f"?item ?v {'?vLabel' if label else ''}", where)
            for row in rows:
                qid, v, vlabel = row[0], row[1], (row[2] if label and len(row) > 2 else None)
                if qid and v:
                    claims.add((qid, p, v, vlabel))
            n += len(rows)
        meta = _select("?item ?label ?desc ?wp", f"""
              ?item wdt:{prop} [] .
              OPTIONAL {{ ?item rdfs:label ?label . FILTER(LANG(?label) = "en") }}
              OPTIONAL {{ ?item schema:description ?desc . FILTER(LANG(?desc) = "en") }}
              OPTIONAL {{ ?wp schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> }}""")
        for qid, label, desc, wp in meta:
            if qid and qid not in items:
                items[qid] = (qid, kind, label, desc, wp, today)
        log(f"wikidata: {kind}: {n:,} statements, {len(meta):,} item rows")

    with db.connect() as conn:
        run_id = conn.execute(
            "insert into ops.ingest_run (source, entity, dump_date, file_name) values ('wikidata', 'discogs-linked', %s, %s) returning id",
            (today, ENDPOINT),
        ).fetchone()[0]
        conn.commit()
        try:
            with conn.transaction():
                conn.execute("truncate wikidata.item, wikidata.claim")
                with conn.cursor() as cur:
                    with cur.copy("copy wikidata.item (qid, discogs_kind, label_en, description_en, enwiki_url, pulled_on) from stdin") as cp:
                        for row in items.values():
                            cp.write_row(row)
                    with cur.copy("copy wikidata.claim (qid, property, value, value_label) from stdin") as cp:
                        seen = set()
                        for qid, p, v, vl in claims:
                            if (qid, p, v) not in seen:   # one label per value
                                seen.add((qid, p, v))
                                cp.write_row((qid, p, v, vl))
                conn.execute("analyze wikidata.item")
                conn.execute("analyze wikidata.claim")
        except BaseException as e:
            conn.rollback()
            conn.execute("update ops.ingest_run set status='failed', finished_at=now(), error=%s where id=%s", (repr(e)[:2000], run_id))
            conn.commit()
            raise
        conn.execute(
            "update ops.ingest_run set status='succeeded', finished_at=now(), records_seen=%s, records_kept=%s where id=%s",
            (len(claims), len(items), run_id),
        )
        conn.commit()
    log(f"wikidata: done. {len(items):,} items, {len(seen):,} statements in {(time.monotonic() - started) / 60:.1f} min")
    return {"items": len(items), "claims": len(seen)}
