"""Open Vinyl HTTP API, draft v0.

    GET /v1/search          find candidate pressings from whatever you can read off a record
    GET /v1/pressings/{id}  one pressing (Discogs release id) with every source merged in
    POST /v1/identify/cover match a cover photo against embedded Cover Art Archive fronts

Run: `uv run openvinyl serve` then open http://127.0.0.1:8000/docs

Search follows the matcher rules from the MusicBrainz overlap review:
- barcodes compare as digits without leading zeros (UPC-12 == EAN-13)
- a barcode or catalog number finds candidates; it never decides a pressing alone
- every candidate says which fields matched and how strongly, so a person
  (or the identification agent) can see why it ranked where it did
"""

from __future__ import annotations

import re
from typing import Any

import psycopg
from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from psycopg.rows import dict_row

from openvinyl import db

app = FastAPI(title="Open Vinyl API", version="0.0.1",
              description="Open catalog of vinyl pressings built from Discogs (CC0), MusicBrainz (CC0), "
                          "Wikidata (CC0) and Cover Art Archive links.")

# Points per matched field. Tuned by hand for now; the user's own records are the first test set.
WEIGHTS = {"barcode": 35, "catno": 30, "label": 10, "runout": 35, "artist": 15, "title": 15, "country": 5, "year": 5}


def _conn() -> psycopg.Connection:
    return psycopg.connect(db.database_url(), row_factory=dict_row)


def barcode_variants(raw: str) -> list[str]:
    """'0 94638 24181 2' -> ['94638241812', '094638241812', '0094638241812', '00094638241812']"""
    digits = re.sub(r"\D", "", raw).lstrip("0")
    if not digits:
        return []
    return [("0" * pad) + digits for pad in range(0, max(1, 15 - len(digits)))]


def norm_code(raw: str) -> str:
    return re.sub(r"[^0-9A-Za-z]", "", raw).upper()


# --------------------------------------------------------------------------- search

@app.get("/v1/search")
def search(
    barcode: str | None = Query(None, description="as printed; spaces and dashes are fine"),
    catno: str | None = Query(None, description="catalog number, e.g. 'SMAS-11163'"),
    label: str | None = Query(None, description="label name, used to confirm a catno"),
    runout: str | None = Query(None, description="any part of the matrix / runout etching"),
    artist: str | None = None,
    title: str | None = None,
    country: str | None = None,
    year: int | None = None,
    limit: int = Query(10, le=50),
) -> dict[str, Any]:
    if not any([barcode, catno, runout, artist, title]):
        raise HTTPException(400, "give at least one of barcode, catno, runout, artist, title")

    with _conn() as conn:
        # 1. Candidate generation: cheap, indexed lookups. Each source adds release ids.
        cands: dict[int, dict[str, float]] = {}

        def add(rows: list[dict], field: str, score_key: str = "score") -> None:
            for r in rows:
                cands.setdefault(r["release_id"], {})[field] = float(r.get(score_key) or 1.0)

        if barcode and (variants := barcode_variants(barcode)):
            add(conn.execute(
                "select distinct release_id from discogs.release_identifier "
                "where type = 'Barcode' and value_normalized = any(%s) limit 500", (variants,)).fetchall(), "barcode")
        if catno and (c := norm_code(catno)):
            add(conn.execute(
                "select distinct release_id from discogs.release_label where catno_normalized = %s limit 2000",
                (c,)).fetchall(), "catno")
        if runout and len(norm_code(runout)) >= 4:
            add(conn.execute(
                """select release_id, max(similarity(value, %(q)s)) as score
                     from discogs.release_identifier
                    where type = 'Matrix / Runout' and value %% %(q)s
                    group by release_id order by score desc limit 500""", {"q": runout}).fetchall(), "runout")
        if not cands and (artist or title):
            # Text-only lookup: title trigram first, then artist trigram, intersected when both are given.
            conn.execute("set pg_trgm.similarity_threshold = 0.5")
            if title:
                add(conn.execute(
                    "select id as release_id, similarity(title, %(t)s) as score from discogs.release "
                    "where title %% %(t)s order by score desc limit 2000", {"t": title}).fetchall(), "title")
            if artist:
                rows = conn.execute(
                    "select release_id, max(similarity(name, %(a)s)) as score from discogs.release_artist "
                    "where name %% %(a)s " + ("and release_id = any(%(ids)s) " if title else "") +
                    "group by release_id order by score desc limit 2000",
                    {"a": artist, "ids": list(cands)}).fetchall()
                if title:
                    keep = {r["release_id"] for r in rows}
                    cands = {k: v for k, v in cands.items() if k in keep}
                add(rows, "artist")

        if not cands:
            return {"query": _echo(locals()), "count": 0, "candidates": []}

        # 2. Scoring: fetch a compact summary of every candidate and check the remaining fields.
        ids = list(cands)[:3000]
        rows = conn.execute(SUMMARY_SQL + " where r.id = any(%s)", (ids,)).fetchall()
        out = []
        for r in rows:
            m = cands[r["id"]]
            if catno and "catno" not in m and any(norm_code(c or "") == norm_code(catno) for c in r["catnos"]):
                m["catno"] = 1.0
            if label and r["labels"]:
                m["label"] = max(_sim(label, lb) for lb in r["labels"])
            if artist and "artist" not in m and r["artist"]:
                m["artist"] = _sim(artist, r["artist"])
            if title and "title" not in m:
                m["title"] = _sim(title, r["title"])
            if country and r["country"]:
                m["country"] = 1.0 if country.lower() == r["country"].lower() else 0.0
            if year and r["released"]:
                m["year"] = 1.0 if str(year) == r["released"][:4] else 0.0
            score = sum(WEIGHTS[f] * v for f, v in m.items())
            out.append({"score": round(score, 1), "matched": {f: round(v, 2) for f, v in m.items()}, **_public_summary(r)})
        out.sort(key=lambda c: c["score"], reverse=True)
        return {"query": _echo(locals()), "count": len(out), "candidates": out[:limit],
                "note": _ambiguity_note(out)}


def _echo(scope: dict) -> dict:
    keys = ["barcode", "catno", "label", "runout", "artist", "title", "country", "year"]
    return {k: scope[k] for k in keys if scope.get(k) is not None}


def _sim(a: str, b: str) -> float:
    """Cheap trigram-ish similarity in Python, same idea as pg_trgm, for re-scoring a few thousand rows."""
    def grams(s: str) -> set[str]:
        s = "  " + re.sub(r"[^0-9a-z]+", " ", s.lower()).strip() + " "
        return {s[i:i + 3] for i in range(len(s) - 2)}
    ga, gb = grams(a), grams(b)
    return len(ga & gb) / len(ga | gb) if ga and gb else 0.0


def _ambiguity_note(out: list[dict]) -> str | None:
    if len(out) >= 2 and out[0]["score"] - out[1]["score"] < 10:
        return ("Top candidates are close. Add a runout etching, label or country to tell the pressings apart.")
    return None


SUMMARY_SQL = """
select r.id, r.title, r.country, r.released, r.master_id,
       (select string_agg(coalesce(a.anv, a.name) || coalesce(' ' || nullif(a.join_text, ',') || ' ',
                case when a.join_text = ',' then ', ' else '' end), '' order by a.position)
          from discogs.release_artist a where a.release_id = r.id) as artist,
       array(select l.name from discogs.release_label l where l.release_id = r.id order by l.position) as labels,
       array(select l.catno from discogs.release_label l where l.release_id = r.id order by l.position) as catnos,
       (select string_agg(f.qty || ' × ' || f.name || coalesce(', ' || array_to_string(f.descriptions, ', '), '')
                          || coalesce(', ' || f.text, ''), ' + ' order by f.position)
          from discogs.release_format f where f.release_id = r.id) as format
  from discogs.release r
"""


def _public_summary(r: dict) -> dict:
    return {
        "id": r["id"], "artist": r["artist"], "title": r["title"],
        "label": [{"name": n, "catno": c} for n, c in zip(r["labels"], r["catnos"])],
        "country": r["country"], "released": r["released"], "format": r["format"],
        "album_id": r["master_id"],
        "url": f"/v1/pressings/{r['id']}",
    }


# --------------------------------------------------------------------------- pressing

@app.get("/v1/pressings/{release_id}")
def pressing(release_id: int) -> dict[str, Any]:
    with _conn() as conn:
        r = conn.execute(SUMMARY_SQL + " where r.id = %s", (release_id,)).fetchone()
        if not r:
            raise HTTPException(404, f"no vinyl pressing with Discogs release id {release_id}")
        raw = conn.execute("select raw->>'notes' as notes, data_quality, dump_date from discogs.release where id = %s",
                           (release_id,)).fetchone()
        idents = conn.execute(
            "select type, value, description from discogs.release_identifier where release_id = %s order by position",
            (release_id,)).fetchall()
        formats = conn.execute(
            "select name, qty, text, descriptions from discogs.release_format where release_id = %s order by position",
            (release_id,)).fetchall()
        tracks = conn.execute(
            "select side_pos, title, duration from discogs.release_track where release_id = %s order by position",
            (release_id,)).fetchall()
        made = conn.execute(
            """select entity_type_name as role, name, company_id as id from discogs.release_company
                where release_id = %s and entity_type_name in ('Pressed By','Mastered At','Lacquer Cut At',
                      'Manufactured By','Plated By','Made By','Printed By','Distributed By')
               union all
               select role, name, artist_id from discogs.release_credit
                where release_id = %s and (role ilike '%%lacquer cut%%' or role ilike '%%mastered by%%')""",
            (release_id, release_id)).fetchall()
        album = conn.execute(
            """select m.id, m.title, m.year, m.main_release_id, m.genres, m.styles,
                      (select count(*) from discogs.release v where v.master_id = m.id) as vinyl_versions
                 from discogs.master m where m.id = %s""", (r["master_id"],)).fetchone() if r["master_id"] else None
        mb = conn.execute(
            """select mr.id, mr.gid, mr.barcode, mr.barcode_normalized, rg.gid as rg_gid, rg.name as rg_title,
                      (select name from musicbrainz.release_status s where s.id = mr.status) as status,
                      (select name from musicbrainz.release_packaging p where p.id = mr.packaging) as packaging
                 from musicbrainz.discogs_xref x
                 join musicbrainz.release mr on mr.id = x.mb_id
                 join musicbrainz.release_group rg on rg.id = mr.release_group
                where x.mb_entity = 'release' and x.discogs_entity = 'release' and x.discogs_id = %s
                order by mr.id""", (release_id,)).fetchall()
        images = conn.execute(
            """select ca.release as mb_release_id, ca.id, at.name as type, mr.gid
                 from cover_art_archive.cover_art ca
                 join musicbrainz.release mr on mr.id = ca.release
                 left join cover_art_archive.cover_art_type t on t.id = ca.id
                 left join cover_art_archive.art_type at on at.id = t.type_id
                where ca.release = any(%s) order by ca.release, ca.ordering""",
            ([m["id"] for m in mb],)).fetchall()
        wd = conn.execute(
            """select i.qid, i.label_en, i.enwiki_url, i.discogs_kind,
                      array(select c.value_label from wikidata.claim c
                             where c.qid = i.qid and c.property = 'P136' and c.value_label is not null) as genres
                 from wikidata.claim x join wikidata.item i on i.qid = x.qid
                where (x.property = 'P2206' and x.value = %s) or (x.property = 'P1954' and x.value = %s)""",
            (str(release_id), str(r["master_id"] or -1))).fetchall()

    barcodes = [i["value"] for i in idents if i["type"] == "Barcode"]
    flags = _flags(formats, raw["notes"])
    conflicts = []
    for m in mb:
        if m["barcode_normalized"] and barcodes and not any(
                re.sub(r"\D", "", b).lstrip("0") == re.sub(r"\D", "", m["barcode"]).lstrip("0") for b in barcodes):
            conflicts.append({"field": "barcode", "discogs": barcodes, "musicbrainz": m["barcode"], "mb_release": str(m["gid"])})
    extra_barcodes = sorted({m["barcode"] for m in mb if m["barcode"] and not barcodes})

    return {
        "id": release_id,
        "ids": {
            "discogs_release": release_id, "discogs_master": r["master_id"],
            "musicbrainz_releases": [str(m["gid"]) for m in mb],
            "musicbrainz_release_group": str(mb[0]["rg_gid"]) if mb else None,
            "wikidata": [w["qid"] for w in wd],
        },
        "artist": r["artist"], "title": r["title"],
        "label": [{"name": n, "catno": c} for n, c in zip(r["labels"], r["catnos"])],
        "country": r["country"], "released": r["released"],
        "format": [{"name": f["name"], "qty": f["qty"], "descriptions": f["descriptions"], "text": f["text"]} for f in formats],
        "identifiers": {
            "barcodes": barcodes + extra_barcodes,
            "barcode_source": "discogs" if barcodes else ("musicbrainz" if extra_barcodes else None),
            "runouts": [{"value": i["value"], "where": i["description"]} for i in idents if i["type"] == "Matrix / Runout"],
            "other": [{"type": i["type"], "value": i["value"], "where": i["description"]}
                      for i in idents if i["type"] not in ("Barcode", "Matrix / Runout")],
        },
        "manufacturing": [{"role": m["role"], "name": m["name"], "discogs_id": m["id"]} for m in made],
        "flags": flags,
        "tracklist": [{"position": t["side_pos"], "title": t["title"], "duration": t["duration"]} for t in tracks],
        "album": album and {
            "id": album["id"], "title": album["title"], "year": album["year"],
            "vinyl_versions": album["vinyl_versions"], "is_main_release": album["main_release_id"] == release_id,
            "genres": album["genres"], "styles": album["styles"],
            "wikidata_genres": sorted({g for w in wd if w["discogs_kind"] == "master" for g in w["genres"]}),
        },
        "images": [{
            "type": i["type"], "source": "coverartarchive",
            "url": f"https://coverartarchive.org/release/{i['gid']}/{i['id']}.jpg",
            "thumb_250": f"https://coverartarchive.org/release/{i['gid']}/{i['id']}-250.jpg",
        } for i in images],
        "links": {
            "discogs": f"https://www.discogs.com/release/{release_id}",
            "musicbrainz": [f"https://musicbrainz.org/release/{m['gid']}" for m in mb],
            "wikipedia": sorted({w["enwiki_url"] for w in wd if w["enwiki_url"]}),
        },
        "conflicts": conflicts,
        "provenance": {
            "discogs": {"dump": str(raw["dump_date"]), "data_quality": raw["data_quality"], "license": "CC0"},
            "musicbrainz": {"linked": len(mb), "license": "CC0"} if mb else None,
            "wikidata": {"items": len(wd), "license": "CC0"} if wd else None,
            "images": "links to the Cover Art Archive; images are not CC0 and are not stored",
        },
        "notes": raw["notes"],
    }


RUN_SIZE = re.compile(
    r"(?:limited|numbered|pressed|pressing|edition)[^.\n]{0,40}?\b(\d{1,3}(?:[,.]\d{3})*|\d{2,6})\b"
    r"|\b(\d{1,3}(?:[,.]\d{3})*|\d{2,6})\b[^.\n]{0,25}?(?:copies|units|pressed)", re.I)


def _flags(formats: list[dict], notes: str | None) -> dict:
    desc = {d for f in formats for d in (f["descriptions"] or [])}
    flags = {
        "limited": "Limited Edition" in desc, "numbered": "Numbered" in desc,
        "promo": "Promo" in desc, "test_pressing": "Test Pressing" in desc,
        "reissue": "Reissue" in desc, "colored_vinyl": any(f["text"] for f in formats),
        "run_size": None,
    }
    if notes and (m := RUN_SIZE.search(notes)):
        n = int(re.sub(r"\D", "", m.group(1) or m.group(2)))
        if 10 <= n <= 1_000_000:
            flags["run_size"] = {"copies": n, "evidence": notes[max(0, m.start() - 30): m.end() + 30].strip(),
                                 "source": "discogs notes, parsed"}
    return flags


# --------------------------------------------------------------------------- cover photo

@app.post("/v1/identify/cover")
async def identify_cover(photo: UploadFile = File(...), k: int = Query(10, le=50)) -> dict[str, Any]:
    from openvinyl import covers  # needs the optional `embed` extra

    rows = covers.similar(await photo.read(), k)
    return {"embedded_covers": "front covers of Discogs-linked MusicBrainz releases",
            "candidates": [{"id": d, "musicbrainz_release": str(g), "title": t, "similarity": round(float(s), 3),
                            "url": f"/v1/pressings/{d}"} for d, g, t, s in rows]}


@app.get("/v1/health")
def health() -> dict[str, Any]:
    with _conn() as conn:
        runs = conn.execute(
            """select distinct on (source, entity) source, entity, dump_date, status, finished_at
                 from ops.ingest_run order by source, entity, id desc""").fetchall()
    return {"status": "ok", "sources": runs}
