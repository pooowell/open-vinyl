"""Open Vinyl HTTP API, draft v0.

The API serves data; narrowing a pressing down step by step is an application concern.

    POST /v1/identify                 cover photo -> album candidates
    GET  /v1/albums?q=                text -> albums
    GET  /v1/albums/{id}              one album
    GET  /v1/albums/{id}/pressings    its pressings, filterable, with facet counts
    GET  /v1/pressings/{id}           one pressing (Discogs release id), all sources merged
    GET  /v1/search                   exact codes (barcode, catno, runout) -> pressings
    GET  /v1/health                   what's loaded

Run: `uv run openvinyl serve`, then open http://127.0.0.1:8000/docs

Rules from the MusicBrainz overlap review:
- barcodes compare as digits without leading zeros (UPC-12 == EAN-13)
- a barcode or catalog number finds candidates; it never decides a pressing alone
- every candidate says which fields matched and how strongly
"""

from __future__ import annotations

import re
from typing import Any

import psycopg
from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from psycopg.rows import dict_row

from openvinyl import db

app = FastAPI(title="Open Vinyl API", version="0.0.2",
              description="Open catalog of vinyl albums and pressings built from Discogs (CC0), MusicBrainz (CC0), "
                          "Wikidata (CC0) and Cover Art Archive links.")

# Points per matched field in /v1/search. Hand-tuned; the user's own records are the first test set.
WEIGHTS = {"barcode": 35, "catno": 30, "runout": 35, "label": 10, "artist": 10, "title": 10, "country": 5, "year": 5}
FACETS = {"country": "country", "year": "year", "label": "labels", "format": "descriptions", "plant": "plants"}
COLOR_WORDS = re.compile(
    r"\b(red|blue|green|yellow|orange|purple|violet|pink|white|clear|transparent|translucent|gold|silver|"
    r"grey|gray|brown|black ice|smoke|splatter|marbled?|swirl|colou?red|picture disc|glow|neon|opaque|"
    r"cream|teal|magenta|bone|coke bottle|mint|aqua|tan|olive)\b", re.I)


def _conn() -> psycopg.Connection:
    return psycopg.connect(db.database_url(), row_factory=dict_row)


def barcode_variants(raw: str) -> list[str]:
    """'0 94638 24181 2' -> ['94638241812', '094638241812', '0094638241812', '00094638241812']"""
    digits = re.sub(r"\D", "", raw).lstrip("0")
    if not digits:
        return []
    return [("0" * pad) + digits for pad in range(0, max(1, 15 - len(digits)))]


def norm_code(raw: str) -> str:
    # Must match discogs.norm_code in SQL, which keeps any Unicode letter or digit ([:alnum:]),
    # e.g. the "φ" in Decca runouts or Japanese text. ASCII-only here missed those etchings.
    return re.sub(r"[\W_]", "", raw).upper()


def _caa(gid: Any, image_id: Any, size: int | None = None) -> str | None:
    if not gid or not image_id:
        return None
    return f"https://coverartarchive.org/release/{gid}/{image_id}{'-' + str(size) if size else ''}.jpg"


# --------------------------------------------------------------------------- albums

ALBUM_COLS = """a.id, a.kind, a.title, a.artist, a.year, a.vinyl_versions, a.genres, a.styles, a.wikidata_genres,
                a.discogs_master_id, a.main_release_id, a.mb_release_group, a.mb_release_group_source,
                a.wikidata_qid, a.enwiki_url, a.cover_mb_release, a.cover_image_id"""


def _album_card(a: dict, **extra: Any) -> dict:
    return {
        "id": a["id"], "artist": a["artist"], "title": a["title"], "year": a["year"],
        "vinyl_versions": a["vinyl_versions"],
        "cover": _caa(a["cover_mb_release"], a["cover_image_id"], 250),
        "genres": a["genres"], **extra,
        "url": f"/v1/albums/{a['id']}",
    }


@app.get("/v1/albums")
def albums(q: str = Query(..., min_length=2, description="artist and/or title, any order"),
           limit: int = Query(20, le=100)) -> dict[str, Any]:
    """Text search over albums. Ranked by word similarity, then by number of vinyl versions."""
    with _conn() as conn:
        conn.execute("set pg_trgm.word_similarity_threshold = 0.5")
        rows = conn.execute(
            # The index finds candidates; ranking then ignores "the" (so "jay-z blueprint" fits
            # "jay-z the blueprint"), adds whole-string similarity (so "gorillaz gorillaz" prefers
            # the self-titled album over "gorillaz demon days"), plus a small boost for albums with
            # many vinyl versions so the well-known album beats a one-off bootleg.
            f"""select {ALBUM_COLS}, word_similarity(%(q)s, a.search_text) as score,
                      word_similarity(n.q, n.t) + 0.3 * similarity(n.q, n.t)
                        + 0.05 * ln(1 + a.vinyl_versions) as rank
                  from catalog.album a,
                       lateral (select regexp_replace(%(q)s, '\\mthe\\M\\s*', '', 'g') as q,
                                       regexp_replace(a.search_text, '\\mthe\\M\\s*', '', 'g') as t) n
                 where %(q)s <%% a.search_text
                 order by rank desc
                 limit %(limit)s""", {"q": q.lower(), "limit": limit}).fetchall()
    return {"query": q, "count": len(rows), "albums": [_album_card(r, score=round(r["score"], 2)) for r in rows]}


@app.get("/v1/albums/{album_id}")
def album(album_id: str) -> dict[str, Any]:
    with _conn() as conn:
        a = conn.execute(f"select {ALBUM_COLS} from catalog.album a where a.id = %s", (album_id,)).fetchone()
        if not a:
            raise HTTPException(404, f"no album {album_id}")
        links = conn.execute(
            """select album_link, count(*) as n, min(album_confidence) as confidence, min(album_reason) as reason
                 from catalog.pressing where album_id = %s group by 1 order by 2 desc""", (album_id,)).fetchall()
    return {
        **_album_card(a),
        "kind": a["kind"],
        "styles": a["styles"], "wikidata_genres": a["wikidata_genres"],
        "main_release": a["main_release_id"] and f"/v1/pressings/{a['main_release_id']}",
        "ids": {"discogs_master": a["discogs_master_id"], "musicbrainz_release_group": a["mb_release_group"] and str(a["mb_release_group"]),
                "musicbrainz_release_group_source": a["mb_release_group_source"], "wikidata": a["wikidata_qid"]},
        "links": {
            "discogs": a["discogs_master_id"] and f"https://www.discogs.com/master/{a['discogs_master_id']}",
            "musicbrainz": a["mb_release_group"] and f"https://musicbrainz.org/release-group/{a['mb_release_group']}",
            "wikipedia": a["enwiki_url"],
        },
        # How the pressings were attached to this album: by Discogs, or by our grouping rules.
        "membership": [{"link": l["album_link"], "pressings": l["n"], "confidence": l["confidence"],
                        "example_reason": l["reason"]} for l in links],
        "pressings": f"/v1/albums/{album_id}/pressings",
    }


@app.get("/v1/albums/{album_id}/pressings")
def album_pressings(
    album_id: str,
    country: str | None = None,
    year: int | None = None,
    label: str | None = Query(None, description="exact label name, as listed in the label facet"),
    format: list[str] = Query([], description="format descriptions that must all apply, e.g. LP, Reissue"),
    plant: str | None = Query(None, description="pressing plant, as listed in the plant facet"),
    catno: str | None = None,
    limit: int = Query(50, le=500),
    offset: int = 0,
) -> dict[str, Any]:
    """Pressings of one album, with facet counts over the filtered set.

    Facets are what an app needs to let someone narrow down (by country, year, label,
    format and plant). Which question to ask next is up to the app.
    """
    where, params = ["album_id = %(album)s"], {"album": album_id}
    if country:
        where.append("country = %(country)s"); params["country"] = country
    if year:
        where.append("year = %(year)s"); params["year"] = year
    if label:
        where.append("%(label)s = any(labels)"); params["label"] = label
    if format:
        where.append("descriptions @> %(format)s"); params["format"] = format
    if plant:
        where.append("%(plant)s = any(plants)"); params["plant"] = plant
    if catno:
        where.append("exists (select 1 from unnest(catnos) c where upper(regexp_replace(c, '[^[:alnum:]]', '', 'g')) = %(catno)s)")
        params["catno"] = norm_code(catno)
    filt = " and ".join(where)

    with _conn() as conn:
        if not conn.execute("select 1 from catalog.album where id = %s", (album_id,)).fetchone():
            raise HTTPException(404, f"no album {album_id}")
        total = conn.execute(f"select count(*) as n from catalog.pressing where {filt}", params).fetchone()["n"]
        facets: dict[str, list[dict]] = {}
        for name, col in FACETS.items():
            value = f"unnest({col})" if col in ("labels", "descriptions", "plants") else col
            rows = conn.execute(  # count pressings, not values: a pressing can list a label twice
                f"""select v as value, count(distinct release_id) as n
                      from (select release_id, {value} as v from catalog.pressing where {filt}) s
                     where v is not null group by v order by n desc, v limit 30""", params).fetchall()
            facets[name] = [{"value": r["value"], "count": r["n"]} for r in rows]
        rows = conn.execute(
            f"""select p.*, (select count(*) from cover_art_archive.cover_art ca join musicbrainz.release mr
                               on mr.id = ca.release where mr.gid = p.mb_release) as images
                  from catalog.pressing p where {filt}
                 order by p.year nulls last, p.country, p.release_id limit %(limit)s offset %(offset)s""",
            {**params, "limit": limit, "offset": offset}).fetchall()
    return {
        "album": album_id,
        "filters": {k: v for k, v in dict(country=country, year=year, label=label, format=format or None,
                                           plant=plant, catno=catno).items() if v},
        "total": total, "limit": limit, "offset": offset,
        "facets": facets,
        "pressings": [_pressing_row(r) for r in rows],
    }


def _pressing_row(r: dict) -> dict:
    return {
        "id": r["release_id"], "artist": r["artist"], "title": r["title"],
        "country": r["country"], "year": r["year"], "released": r["released"],
        "label": [{"name": n, "catno": c} for n, c in zip(r["labels"], r["catnos"])],
        "format": r["descriptions"], "format_text": r["format_text"], "plants": r["plants"],
        "has_barcode": r["has_barcode"], "runouts": r["runout_count"],
        "images": r.get("images", 0),
        "album": {"id": r["album_id"], "link": r["album_link"], "confidence": r["album_confidence"]},
        "url": f"/v1/pressings/{r['release_id']}",
    }


# --------------------------------------------------------------------------- identify

@app.post("/v1/identify")
async def identify(photo: UploadFile = File(..., description="photo of the front cover"),
                   k: int = Query(5, le=25)) -> dict[str, Any]:
    """Cover photo -> album candidates. Picking the pressing comes after, via /v1/albums/{id}/pressings."""
    from openvinyl import covers  # needs the optional `embed` extra

    hits = covers.similar_albums(await photo.read(), k)
    with _conn() as conn:
        cards = {r["id"]: r for r in conn.execute(
            f"select {ALBUM_COLS} from catalog.album a where a.id = any(%s)", ([h["album_id"] for h in hits],)).fetchall()}
        indexed = conn.execute("select count(*) as n from cover.embedding").fetchone()["n"]
    return {
        "covers_indexed": indexed,
        "candidates": [_album_card(cards[h["album_id"]], similarity=round(h["similarity"], 3),
                                   matched_pressings=h["matched_pressings"])
                       for h in hits if h["album_id"] in cards],
    }


# --------------------------------------------------------------------------- exact codes

@app.get("/v1/search")
def search(
    barcode: str | None = Query(None, description="as printed; spaces and dashes are fine"),
    catno: str | None = Query(None, description="catalog number, e.g. 'SMAS-11163'"),
    runout: str | None = Query(None, description="any part of a matrix / runout etching"),
    label: str | None = Query(None, description="confirms a catno or barcode"),
    artist: str | None = Query(None, description="re-ranks code matches"),
    title: str | None = Query(None, description="re-ranks code matches"),
    country: str | None = None,
    year: int | None = None,
    limit: int = Query(10, le=50),
) -> dict[str, Any]:
    """Codes read off a record -> pressings, each with its album. For text, use /v1/albums."""
    if not any([barcode, catno, runout]):
        raise HTTPException(400, "give a barcode, catno or runout; for artist/title use /v1/albums?q=")

    with _conn() as conn:
        cands: dict[int, dict[str, float]] = {}

        def add(rows: list[dict], field: str) -> None:
            for r in rows:
                cands.setdefault(r["release_id"], {})[field] = float(r.get("score") or 1.0)

        if barcode and (variants := barcode_variants(barcode)):
            add(conn.execute("select distinct release_id from discogs.release_identifier "
                             "where type = 'Barcode' and value_normalized = any(%s) limit 500", (variants,)).fetchall(), "barcode")
        if catno and (c := norm_code(catno)):
            add(conn.execute("select distinct release_id from discogs.release_label where catno_normalized = %s limit 2000",
                             (c,)).fetchall(), "catno")
        if runout and len(rq := norm_code(runout)) >= 4:
            # Containment on normalized text (fast with the 0008 index), scored by how much
            # of the etching the fragment covers.
            add(conn.execute(
                """select release_id, max(length(%(q)s)::real / greatest(length(value_normalized), 1)) as score
                     from discogs.release_identifier
                    where type = 'Matrix / Runout' and value_normalized like '%%' || %(q)s || '%%'
                    group by release_id order by score desc limit 1000""", {"q": rq}).fetchall(), "runout")
            for r in cands.values():  # a contained fragment is a match; scale 0.6..1.0 by coverage
                if "runout" in r:
                    r["runout"] = round(0.6 + 0.4 * r["runout"], 2)

        if not cands:
            return {"query": _echo(locals()), "count": 0, "candidates": []}

        rows = conn.execute("select * from catalog.pressing where release_id = any(%s)", (list(cands)[:3000],)).fetchall()
        out = []
        for r in rows:
            m = cands[r["release_id"]]
            if catno and "catno" not in m and any(norm_code(c or "") == norm_code(catno) for c in r["catnos"]):
                m["catno"] = 1.0
            if label and r["labels"]:
                m["label"] = round(max(_sim(label, lb) for lb in r["labels"]), 2)
            if artist and r["artist"]:
                m["artist"] = round(_sim(artist, r["artist"]), 2)
            if title:
                m["title"] = round(_sim(title, r["title"]), 2)
            if country and r["country"]:
                m["country"] = 1.0 if country.lower() == r["country"].lower() else 0.0
            if year and r["year"]:
                m["year"] = 1.0 if year == r["year"] else 0.0
            score = sum(WEIGHTS[f] * v for f, v in m.items())
            out.append({"score": round(score, 1), "matched": m, **_pressing_row(r)})
        out.sort(key=lambda c: c["score"], reverse=True)
        top = out[:limit]
        return {"query": _echo(locals()), "count": len(out),
                "albums": sorted({c["album"]["id"] for c in out}),  # distinct albums among all matches
                "candidates": top, "note": _ambiguity_note(out)}


def _echo(scope: dict) -> dict:
    keys = ["barcode", "catno", "runout", "label", "artist", "title", "country", "year"]
    return {k: scope[k] for k in keys if scope.get(k) is not None}


def _sim(a: str, b: str) -> float:
    """Trigram similarity in Python (same idea as pg_trgm), for re-scoring a few thousand rows."""
    def grams(s: str) -> set[str]:
        s = "  " + re.sub(r"[^0-9a-z]+", " ", s.lower()).strip() + " "
        return {s[i:i + 3] for i in range(len(s) - 2)}
    ga, gb = grams(a), grams(b)
    return len(ga & gb) / len(ga | gb) if ga and gb else 0.0


def _ambiguity_note(out: list[dict]) -> str | None:
    if len(out) >= 2 and out[0]["score"] - out[1]["score"] < 10:
        tied = sum(1 for c in out if out[0]["score"] - c["score"] < 10)
        return f"{tied} pressings score within 10 points. A runout etching, label or country would separate them."
    return None


# --------------------------------------------------------------------------- pressing

@app.get("/v1/pressings/{release_id}")
def pressing(release_id: int) -> dict[str, Any]:
    with _conn() as conn:
        p = conn.execute("select * from catalog.pressing where release_id = %s", (release_id,)).fetchone()
        if not p:
            raise HTTPException(404, f"no vinyl pressing with Discogs release id {release_id}")
        a = conn.execute(f"select {ALBUM_COLS} from catalog.album a where a.id = %s", (p["album_id"],)).fetchone()
        raw = conn.execute("select raw->>'notes' as notes, data_quality, dump_date from discogs.release where id = %s",
                           (release_id,)).fetchone()
        idents = conn.execute("select type, value, description from discogs.release_identifier "
                              "where release_id = %s order by position", (release_id,)).fetchall()
        formats = conn.execute("select name, qty, text, descriptions from discogs.release_format "
                               "where release_id = %s order by position", (release_id,)).fetchall()
        tracks = conn.execute("select side_pos, title, duration from discogs.release_track "
                              "where release_id = %s order by position", (release_id,)).fetchall()
        made = conn.execute(
            """select entity_type_name as role, name, company_id as id from discogs.release_company
                where release_id = %s and entity_type_name in ('Pressed By','Mastered At','Lacquer Cut At',
                      'Manufactured By','Plated By','Made By','Printed By','Distributed By')
               union all
               select role, name, artist_id from discogs.release_credit
                where release_id = %s and (role ilike '%%lacquer cut%%' or role ilike '%%mastered by%%')""",
            (release_id, release_id)).fetchall()
        mb = conn.execute(
            """select mr.id, mr.gid, mr.barcode, mr.barcode_normalized,
                      (select name from musicbrainz.release_status s where s.id = mr.status) as status,
                      (select name from musicbrainz.release_packaging p where p.id = mr.packaging) as packaging
                 from musicbrainz.discogs_xref x join musicbrainz.release mr on mr.id = x.mb_id
                where x.mb_entity = 'release' and x.discogs_entity = 'release' and x.discogs_id = %s
                order by mr.id""", (release_id,)).fetchall()
        images = conn.execute(
            """select ca.id, at.name as type, mr.gid
                 from cover_art_archive.cover_art ca
                 join musicbrainz.release mr on mr.id = ca.release
                 left join cover_art_archive.cover_art_type t on t.id = ca.id
                 left join cover_art_archive.art_type at on at.id = t.type_id
                where ca.release = any(%s) order by ca.release, ca.ordering""", ([m["id"] for m in mb],)).fetchall()
        wd = conn.execute("""select i.qid from wikidata.claim c join wikidata.item i on i.qid = c.qid
                              where c.property = 'P2206' and c.value = %s""", (str(release_id),)).fetchall()

    barcodes = [i["value"] for i in idents if i["type"] == "Barcode"]
    conflicts = [{"field": "barcode", "discogs": barcodes, "musicbrainz": m["barcode"], "mb_release": str(m["gid"])}
                 for m in mb if m["barcode_normalized"] and barcodes and not any(
                     re.sub(r"\D", "", b).lstrip("0") == re.sub(r"\D", "", m["barcode"]).lstrip("0") for b in barcodes)]
    extra_barcodes = sorted({m["barcode"] for m in mb if m["barcode"] and not barcodes})

    image_list = [{"type": i["type"], "of": "this pressing", "url": _caa(i["gid"], i["id"]),
                   "thumb_250": _caa(i["gid"], i["id"], 250)} for i in images]
    if not image_list and a["cover_image_id"]:
        # No pressing-level images: show the album's cover, labelled so nobody mistakes it for this pressing.
        image_list = [{"type": "Front", "of": "album (another pressing)", "url": _caa(a["cover_mb_release"], a["cover_image_id"]),
                       "thumb_250": _caa(a["cover_mb_release"], a["cover_image_id"], 250)}]

    return {
        "id": release_id,
        "album": {**_album_card(a), "link": p["album_link"], "confidence": p["album_confidence"], "reason": p["album_reason"]},
        "ids": {"discogs_release": release_id, "musicbrainz_releases": [str(m["gid"]) for m in mb],
                "wikidata": [w["qid"] for w in wd]},
        "artist": p["artist"], "title": p["title"],
        "label": [{"name": n, "catno": c} for n, c in zip(p["labels"], p["catnos"])],
        "country": p["country"], "released": p["released"],
        "format": [{"name": f["name"], "qty": f["qty"], "descriptions": f["descriptions"], "text": f["text"]} for f in formats],
        "identifiers": {
            "barcodes": barcodes + extra_barcodes,
            "barcode_source": "discogs" if barcodes else ("musicbrainz" if extra_barcodes else None),
            "runouts": [{"value": i["value"], "where": i["description"]} for i in idents if i["type"] == "Matrix / Runout"],
            "other": [{"type": i["type"], "value": i["value"], "where": i["description"]}
                      for i in idents if i["type"] not in ("Barcode", "Matrix / Runout")],
        },
        "manufacturing": [{"role": m["role"], "name": m["name"], "discogs_id": m["id"]} for m in made],
        "flags": _flags(formats, raw["notes"]),
        "tracklist": [{"position": t["side_pos"], "title": t["title"], "duration": t["duration"]} for t in tracks],
        "images": image_list,
        "links": {"discogs": f"https://www.discogs.com/release/{release_id}",
                  "musicbrainz": [f"https://musicbrainz.org/release/{m['gid']}" for m in mb]},
        "conflicts": conflicts,
        "provenance": {
            "discogs": {"dump": str(raw["dump_date"]), "data_quality": raw["data_quality"], "license": "CC0"},
            "musicbrainz": {"linked": len(mb), "license": "CC0"} if mb else None,
            "images": "links to the Cover Art Archive; images are not CC0 and are not stored",
        },
        "notes": raw["notes"],
    }


RUN_SIZE = re.compile(
    r"(?:limited|numbered|pressed|pressing|edition)[^.\n]{0,40}?\b(\d{1,3}(?:[,.]\d{3})*|\d{2,6})\b"
    r"|\b(\d{1,3}(?:[,.]\d{3})*|\d{2,6})\b[^.\n]{0,25}?(?:copies|units|pressed)", re.I)


def _flags(formats: list[dict], notes: str | None) -> dict:
    desc = {d for f in formats for d in (f["descriptions"] or [])}
    texts = " ".join(f["text"] or "" for f in formats)
    color = COLOR_WORDS.search(texts)
    flags = {
        "limited": "Limited Edition" in desc, "numbered": "Numbered" in desc,
        "promo": "Promo" in desc, "test_pressing": "Test Pressing" in desc, "reissue": "Reissue" in desc,
        "colored_vinyl": bool(color), "color_text": texts if color else None,
        "run_size": None,
    }
    if notes and (m := RUN_SIZE.search(notes)):
        n = int(re.sub(r"\D", "", m.group(1) or m.group(2)))
        if 10 <= n <= 1_000_000:
            flags["run_size"] = {"copies": n, "evidence": notes[max(0, m.start() - 30): m.end() + 30].strip(),
                                 "source": "discogs notes, parsed"}
    return flags


@app.get("/v1/health")
def health() -> dict[str, Any]:
    with _conn() as conn:
        runs = conn.execute("""select distinct on (source, entity) source, entity, dump_date, status, finished_at
                                 from ops.ingest_run order by source, entity, id desc""").fetchall()
        counts = conn.execute("""select (select count(*) from catalog.album) as albums,
                                        (select count(*) from catalog.pressing) as pressings,
                                        (select count(*) from cover.embedding) as covers_indexed""").fetchone()
    return {"status": "ok", **counts, "sources": runs}
