"""Open Vinyl HTTP API, draft v0.

The API serves data; narrowing a pressing down step by step is an application concern.

    POST /v1/identify                 cover photo -> album candidates
    GET  /v1/albums?q= | ?barcode= | ?isrc= | ?spotify_id=  text, barcode, ISRC or Spotify ID -> albums
    GET  /v1/albums/match             batch resolve up to 25 text or barcode queries in one request
    GET  /v1/albums/discover          browse popular, recent, or genre/style-filtered vinyl albums
    POST /v1/barcodes/batch           pressing-aware batch lookup of up to 100 barcodes in one request
    GET  /v1/albums/{id}              one album (optional ?include=tracklist)
    GET  /v1/albums/{id}/pressings    its pressings, filterable (including runout), with facet counts
    GET  /v1/pressings/{id}           one pressing (Discogs release id), all sources merged
    GET  /v1/search                   exact codes (barcode, catno, runout) -> pressings
    GET  /v1/derived/rules            how derived fields are made, and how well each rule tests
    POST /v1/contributions            submit a missing or corrected value (stored for review)
    GET  /v1/contributions/{id}       one submission and its automatic checks
    GET  /v1/contributions            the review queue
    GET  /v1/health                   what's loaded

Run: `uv run openvinyl serve`, then open http://127.0.0.1:8000/docs

Rules from the MusicBrainz overlap review:
- barcodes compare as digits without leading zeros (UPC-12 == EAN-13)
- a barcode or catalog number finds candidates; it never decides a pressing alone
- every candidate says which fields matched and how strongly
"""

from __future__ import annotations

import base64
import json
import os
import re
import secrets
import sys
import time
from typing import Any, Literal

import anyio
import psycopg
from fastapi import Depends, FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.utils import get_openapi
from fastapi.responses import JSONResponse, PlainTextResponse
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import PoolTimeout
from pydantic import BaseModel, Field, StrictInt, StrictStr
from starlette.background import BackgroundTask, BackgroundTasks

from openvinyl import __version__, admin, db, telemetry
from openvinyl.keys import RateLimiter

app = FastAPI(title="Open Vinyl API", version=__version__,
              description="Open catalog of vinyl albums and pressings built from Discogs (CC0), MusicBrainz (CC0), "
                          "and Cover Art Archive links.")


@app.exception_handler(psycopg.OperationalError)
@app.exception_handler(PoolTimeout)
async def _db_unavailable(_request: Request, exc: Exception) -> JSONResponse:
    """Return a clean retryable 503 on transient serverless Postgres cold starts or pool blips."""
    print(f"db unavailable: {exc!r}", flush=True)
    telemetry.record_error("db_unavailable", f"{type(exc).__name__}: {str(exc)[:180]}")
    return JSONResponse(
        {"detail": "Catalog database is temporarily unavailable. Please retry in a moment."},
        status_code=503,
        headers={"Retry-After": "2"},
    )

# ---------------------------------------------------------------- keys and rate limits

limiter = RateLimiter()

# Cover photo matching needs PyTorch + CLIP (the `embed` extra) and the cover.embedding table.
# The hosted API leaves it off for now; self-hosters get it when the extra is installed.
def _identify_available() -> bool:
    flag = os.environ.get("OPENVINYL_IDENTIFY", "auto").lower()
    if flag in ("0", "off", "false", "no"):
        return False
    import importlib.util
    return importlib.util.find_spec("open_clip") is not None


IDENTIFY_ENABLED = _identify_available()
OPEN_PATHS = {"/v1/health"}


def _api_key(request: Request) -> str | None:
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:].strip() or None
    return request.headers.get("x-api-key") or None


def client_ip(request: Request) -> str:
    """The caller's IP. Vercel overwrites X-Vercel-Forwarded-For and X-Real-IP on every public
    request, so trust them ahead of X-Forwarded-For (whose leading entries callers can spoof)."""
    vercel_ip = request.headers.get("x-vercel-forwarded-for")
    if vercel_ip:
        return vercel_ip.split(",")[0].strip()
    real = request.headers.get("x-real-ip")
    if real:
        return real.strip()
    xff = request.headers.get("x-forwarded-for")
    if xff:
        return xff.split(",")[-1].strip()
    return request.client.host if request.client else "unknown"


def _apply_cache_headers(request: Request, response: Any, authenticated: bool) -> None:
    if request.method != "GET" or "cache-control" in response.headers:
        return
    path = request.url.path
    if path == "/v1/health":
        response.headers["Cache-Control"] = "no-store"
    elif response.status_code == 200 and (
        path in ("/v1/albums", "/v1/artists", "/v1/labels", "/v1/search", "/v1/derived/rules")
        or path.startswith(("/v1/albums/", "/v1/pressings/", "/v1/artists/", "/v1/labels/"))
    ):
        existing_vary = response.headers.get("Vary", "")
        vary_parts = [p.strip() for p in existing_vary.split(",") if p.strip()]
        for hdr in ("Authorization", "X-API-Key"):
            if hdr.lower() not in {v.lower() for v in vary_parts}:
                vary_parts.append(hdr)
        response.headers["Vary"] = ", ".join(vary_parts)
        if authenticated:
            response.headers["Cache-Control"] = "private, max-age=60"
        else:
            response.headers["Cache-Control"] = "public, max-age=60, s-maxage=3600, stale-while-revalidate=86400"
    elif path == "/v1/me" or path.startswith("/v1/contributions"):
        response.headers["Cache-Control"] = "private, no-store"


def _attach_telemetry(response: Any, event: telemetry.TelemetryEvent) -> None:
    """Schedule post-response telemetry write without clobbering any existing background task."""
    if not telemetry.is_enabled() or not telemetry.should_record(event):
        return
    existing = getattr(response, "background", None)
    if existing is None:
        response.background = BackgroundTask(telemetry.write_event, event)
    elif isinstance(existing, BackgroundTasks):
        existing.add_task(telemetry.write_event, event)
    else:
        tasks = BackgroundTasks([existing])
        tasks.add_task(telemetry.write_event, event)
        response.background = tasks


@app.middleware("http")
async def rate_limit(request: Request, call_next):
    """Every /v1 and /mcp request: identify caller, apply limits, add headers, and emit telemetry."""
    path = request.url.path
    t0 = time.perf_counter()
    ip = client_ip(request)
    ctx_token, outcome = telemetry.begin_request_context()
    try:
        if path == "/v1/admin" or path.startswith("/v1/admin/"):
            response = await call_next(request)
            dur = int((time.perf_counter() - t0) * 1000)
            event = telemetry.build_event(
                request, client_ip=ip, status_code=response.status_code, duration_ms=dur, outcome=outcome
            )
            _attach_telemetry(response, event)
            return response

        if path in OPEN_PATHS:
            response = await call_next(request)
            _apply_cache_headers(request, response, authenticated=False)
            dur = int((time.perf_counter() - t0) * 1000)
            event = telemetry.build_event(
                request, client_ip=ip, status_code=response.status_code, duration_ms=dur, outcome=outcome
            )
            _attach_telemetry(response, event)
            return response

        if not (path.startswith("/v1/") or path == "/mcp" or path.startswith("/mcp/")):
            response = await call_next(request)
            dur = int((time.perf_counter() - t0) * 1000)
            event = telemetry.build_event(
                request, client_ip=ip, status_code=response.status_code, duration_ms=dur, outcome=outcome
            )
            _attach_telemetry(response, event)
            return response

        api_key = _api_key(request)
        tel_on = telemetry.is_enabled()
        try:
            decision = await anyio.to_thread.run_sync(
                lambda: limiter.check(api_key, ip, record_usage=not tel_on)
            )
        except (psycopg.OperationalError, PoolTimeout) as exc:
            response = await _db_unavailable(request, exc)
            dur = int((time.perf_counter() - t0) * 1000)
            event = telemetry.build_event(
                request,
                client_ip=ip,
                status_code=503,
                duration_ms=dur,
                error_code="db_unavailable",
                error_detail=f"{type(exc).__name__}: {str(exc)[:180]}",
                outcome=outcome,
            )
            _attach_telemetry(response, event)
            return response
        if not decision.allowed:
            response = JSONResponse({"detail": decision.error}, status_code=decision.status, headers=decision.headers)
            dur = int((time.perf_counter() - t0) * 1000)
            event = telemetry.build_event(
                request,
                client_ip=ip,
                status_code=decision.status,
                duration_ms=dur,
                caller=decision.caller,
                error_code=decision.reason,
                error_detail=decision.error,
                upstash_fallback=decision.upstash_fallback,
                outcome=outcome,
                record_key_usage=tel_on,
            )
            _attach_telemetry(response, event)
            return response

        request.state.caller = decision.caller
        try:
            response = await call_next(request)
        except Exception as exc:
            dur = int((time.perf_counter() - t0) * 1000)
            if tel_on:
                event = telemetry.build_event(
                    request,
                    client_ip=ip,
                    status_code=500,
                    duration_ms=dur,
                    caller=decision.caller,
                    error_code="unhandled_exception",
                    error_detail=f"{type(exc).__name__}: {str(exc)[:180]}",
                    upstash_fallback=decision.upstash_fallback,
                    outcome=outcome,
                    record_key_usage=True,
                )
                await anyio.to_thread.run_sync(telemetry.write_event, event)
            raise

        response.headers.update(decision.headers)
        _apply_cache_headers(request, response, authenticated=bool(api_key))
        dur = int((time.perf_counter() - t0) * 1000)
        event = telemetry.build_event(
            request,
            client_ip=ip,
            status_code=response.status_code,
            duration_ms=dur,
            caller=decision.caller,
            upstash_fallback=decision.upstash_fallback,
            outcome=outcome,
            record_key_usage=tel_on,
        )
        _attach_telemetry(response, event)
        return response
    finally:
        telemetry.reset_request_context(ctx_token)


# Browsers may call the API from any site: it's open, read-only for GETs, and limited per visitor IP.
# Added after rate_limit so it wraps it, and 429s carry CORS headers too.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "X-API-Key", "Content-Type"],
    expose_headers=["X-RateLimit-Limit", "X-RateLimit-Remaining", "X-RateLimit-Reset", "X-RateLimit-Daily-Limit",
                    "X-RateLimit-Daily-Remaining", "Retry-After"],
    max_age=86400,
)


def _openapi() -> dict[str, Any]:
    if app.openapi_schema:
        return app.openapi_schema
    spec = get_openapi(title=app.title, version=app.version, description=app.description, routes=app.routes)
    spec.setdefault("components", {})["securitySchemes"] = {
        "apiKey": {"type": "http", "scheme": "bearer", "bearerFormat": "ov_live_…",
                   "description": "Optional. Keys raise the rate limit; without one, requests are limited per IP."}}
    spec["security"] = [{}, {"apiKey": []}]  # a key is optional: anonymous callers are limited per IP
    for path, ops in spec["paths"].items():
        if path in OPEN_PATHS:
            for op in ops.values():
                op["security"] = []
    app.openapi_schema = spec
    return spec


app.openapi = _openapi  # type: ignore[method-assign]

# Points per matched field in /v1/search. Hand-tuned; the user's own records are the first test set.
WEIGHTS = {"barcode": 35, "catno": 30, "runout": 35, "label": 10, "artist": 10, "title": 10, "country": 5, "year": 5}
FACETS = {"country": "country", "year": "year", "label": "labels", "format": "descriptions", "plant": "plants"}
COLOR_WORDS_PATTERN = (
    r"\m(red|blue|green|yellow|orange|purple|violet|pink|white|clear|transparent|translucent|gold|silver|"
    r"grey|gray|brown|black ice|smoke|splatter|marbled?|swirl|colou?red|picture disc|glow|neon|opaque|"
    r"cream|teal|magenta|bone|coke bottle|mint|aqua|tan|olive)\M"
)
COLOR_WORDS = re.compile(
    r"\b(red|blue|green|yellow|orange|purple|violet|pink|white|clear|transparent|translucent|gold|silver|"
    r"grey|gray|brown|black ice|smoke|splatter|marbled?|swirl|colou?red|picture disc|glow|neon|opaque|"
    r"cream|teal|magenta|bone|coke bottle|mint|aqua|tan|olive)\b", re.I)

_ALBUM_ID_RE = re.compile(r"^[mgr]\d+$", re.I)


def _encode_cursor(payload: dict[str, Any]) -> str:
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _decode_cursor(token: str) -> dict[str, Any]:
    try:
        padded = token + "=" * (-len(token) % 4)
        obj = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
        if not isinstance(obj, dict):
            raise ValueError("cursor payload must be an object")
        return obj
    except Exception:
        raise HTTPException(422, "invalid pagination cursor") from None


def _escape_like(raw: str) -> str:
    return raw.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _normalize_album_id(raw: str | int) -> str:
    if isinstance(raw, bool):
        raise HTTPException(422, f"invalid album ID {raw!r}: expected m<id>, g<id>, r<id>, or a positive Discogs master ID")
    if isinstance(raw, int):
        if raw <= 0:
            raise HTTPException(422, f"invalid album ID {raw!r}: must be a positive integer")
        return f"m{raw}"
    s = str(raw).strip()
    if s.isdigit():
        n = int(s)
        if n <= 0:
            raise HTTPException(422, f"invalid album ID {raw!r}: must be a positive integer")
        return f"m{n}"
    if _ALBUM_ID_RE.fullmatch(s):
        return s.lower()
    raise HTTPException(422, f"invalid album ID {raw!r}: expected m<id>, g<id>, r<id>, or a positive Discogs master ID")


MAX_PHOTO_BYTES = 5 * 1024 * 1024
MAX_EVIDENCE_BYTES = 16 * 1024


def _conn():
    return db.connection(row_factory=dict_row)


def barcode_variants(raw: str) -> list[str]:
    """'0 94638 24181 2' -> ['94638241812', '094638241812', '0094638241812', '00094638241812']"""
    digits = re.sub(r"\D", "", raw).lstrip("0")
    if not digits:
        return []
    return [("0" * pad) + digits for pad in range(0, max(1, 15 - len(digits)))]


def _upc_a_check_digit(body11: str) -> str:
    """Compute the standard GS1/UPC-A check digit for an 11-digit body."""
    total = sum(int(d) * (3 if i % 2 == 0 else 1) for i, d in enumerate(reversed(body11)))
    return str((10 - total % 10) % 10)


def barcode_wea_fallback_variants(raw: str) -> list[str]:
    """Fallback variants for 1980s WEA sleeves printed/cataloged as 11-digit UPCs without check digit.

    - Valid 12-digit UPC-A (or 13-digit EAN-13 wrapping UPC-A with leading '0') -> also check its
      11-digit checkless body (and leading-zero variants).
    - 11-digit input (typed off an 80s sleeve without check digit) -> compute its UPC-A check digit
      and check the 12/13-digit forms.
    """
    digits = re.sub(r"\D", "", raw)
    if len(digits) == 13 and digits.startswith("0") and _gtin_ok(digits):
        upc12 = digits[1:]
        return barcode_variants(upc12[:-1])
    if len(digits) == 12 and _gtin_ok(digits):
        return barcode_variants(digits[:-1])
    if len(digits) == 11:
        return barcode_variants(digits + _upc_a_check_digit(digits))
    return []


def norm_code(raw: str) -> str:
    # Must match discogs.norm_code in SQL, which keeps any Unicode letter or digit ([:alnum:]),
    # e.g. the "φ" in Decca runouts or Japanese text. ASCII-only here missed those etchings.
    return re.sub(r"[\W_]", "", raw).upper()


_DISCOGS_DISAMBIG = re.compile(r"\s+\(\d{1,3}\)(?=$|\s*[,&/+;])")


def _clean_artist(name: str | None) -> str | None:
    """Strip Discogs disambiguation numbers like 'Sombr (2)' or 'Sombr (2), Phoenix (14)'."""
    if not name:
        return name
    return _DISCOGS_DISAMBIG.sub("", name).strip() or name


def _caa(gid: Any, image_id: Any, size: int | None = None) -> str | None:
    if not gid or not image_id:
        return None
    return f"https://coverartarchive.org/release/{gid}/{image_id}{'-' + str(size) if size else ''}.jpg"


def _caa_rg(rg_gid: Any, size: int = 500) -> str | None:
    """Cover Art Archive release-group front cover fallback when no pressing-level image_id is indexed."""
    if not rg_gid:
        return None
    return f"https://coverartarchive.org/release-group/{rg_gid}/front-{size}"


# --------------------------------------------------------------------------- albums

ALBUM_SEARCH_RANK_SQL = (
    "word_similarity(n.q, n.t) + 0.12 * similarity(n.q, n.t)"
    " + case when n.q = n.t then 0.25 else 0 end"
    " + 0.12 * ln(1 + a.vinyl_versions)"
    " + case when a.release_type = 'album' then 0.06 else 0 end"
)

ALBUM_COLS = """a.id, a.kind, a.release_type, a.title, a.artist, a.artist_ids, a.year, a.vinyl_versions, a.genres, a.styles, a.wikidata_genres,
                a.discogs_master_id, a.main_release_id, a.mb_release_group, a.mb_release_group_source,
                a.wikidata_qid, a.enwiki_url, a.cover_mb_release, a.cover_image_id"""


def _album_card(a: dict, **extra: Any) -> dict:
    cover = _caa(a.get("cover_mb_release"), a.get("cover_image_id"), 500) or _caa_rg(a.get("mb_release_group"), 500)
    cover_lg = _caa(a.get("cover_mb_release"), a.get("cover_image_id"), 1200) or _caa_rg(a.get("mb_release_group"), 1200)
    return {
        "id": a["id"], "artist": _clean_artist(a["artist"]), "title": a["title"], "year": a["year"],
        "release_type": a.get("release_type") or "other",
        "vinyl_versions": a["vinyl_versions"],
        "cover": cover,
        "cover_lg": cover_lg,
        "genres": a["genres"], **extra,
        "url": f"/v1/albums/{a['id']}",
    }


@app.get("/v1/albums", tags=["Albums"], summary='Find albums',
          description='Find albums by text (`q`), by `barcode`, by `isrc` (1–50 comma-separated 12-character recording ISRCs), or by `spotify_id` (1–50 comma-separated 22-character Spotify album IDs via MusicBrainz CC0 URL links). All four return the same album cards.\n\nWith a barcode, each album also carries `pressings`: the pressings that have that barcode. Apps that only need the album (title, artist, cover) can ignore them. `match` tells you how far the barcode got: `one_pressing`, `one_album`, `several_albums` or `none`. 99.2% of Discogs vinyl barcodes land on a single album.\n\nWith `isrc`, returns each requested ISRC alongside its canonical MusicBrainz `recording_mbid`, `track_title`, and matching vinyl `albums`.\n\nWith `spotify_id`, returns each requested Spotify album ID alongside matching vinyl `albums` from MusicBrainz CC0 URL relationships.\n\nText search matches artist and title in any order, ignores "the", and ranks well-known albums above one-off releases with a similar name.')
def albums(q: str | None = Query(None, min_length=2, max_length=200, description="artist and/or title, any order"),
           barcode: str | None = Query(None, max_length=64, description="as printed; spaces, dashes and leading zeros are fine"),
           isrc: str | None = Query(None, description="1 to 50 comma-separated ISRCs (e.g. USUM71502498)"),
           spotify_id: str | None = Query(None, description="1 to 50 comma-separated 22-char Spotify album IDs or URLs"),
           limit: int = Query(20, ge=1, le=100)) -> dict[str, Any]:
    """Find albums by text, by barcode, by ISRC, or by Spotify album ID. All return the same album cards."""
    if spotify_id:
        return _albums_by_spotify_id(spotify_id)
    if isrc:
        return _albums_by_isrc(isrc)
    if barcode:
        return _albums_by_barcode(barcode)
    if not q:
        raise HTTPException(400, "give q (artist and/or title), barcode, isrc, or spotify_id")
    q_clean = q.strip()
    if len(q_clean) < 2:
        raise HTTPException(422, "q must have at least 2 non-space characters")
    with _conn() as conn, conn.transaction():
        conn.execute("set local pg_trgm.word_similarity_threshold = 0.5")
        rows = conn.execute(
            # The index finds candidates; ranking ignores "the" (so "jay-z blueprint" fits
            # "jay-z the blueprint"), rewards exact full-string matches (so "gorillaz gorillaz"
            # keeps the self-titled LP #1), balances whole-string similarity against vinyl pressing
            # count so canonical studio albums outrank short-title obscurities/bootlegs, and gives
            # full-length LPs a slight tiebreaker over EPs/singles.
            f"""select {ALBUM_COLS}, word_similarity(%(q)s, a.search_text) as score,
                      {ALBUM_SEARCH_RANK_SQL} as rank
                  from catalog.album a,
                       lateral (select trim(regexp_replace(%(q)s, '\\mthe\\M\\s*', '', 'g')) as q,
                                       trim(regexp_replace(a.search_text, '\\mthe\\M\\s*', '', 'g')) as t) n
                 where %(q)s <%% a.search_text
                 order by rank desc
                 limit %(limit)s""", {"q": q_clean.lower(), "limit": limit}).fetchall()
    telemetry.record_result_count(len(rows))
    return {"query": q_clean, "count": len(rows), "albums": [_album_card(r, score=round(r["score"], 2)) for r in rows]}


_ISRC_RE = re.compile(r"^[A-Z]{2}[A-Z0-9]{3}\d{7}$")
_SPOTIFY_ID_RE = re.compile(r"^[A-Za-z0-9]{22}$")
_SPOTIFY_URL_RE = re.compile(r"(?:(?:open|play)\.spotify\.com/album/|spotify:album:)([A-Za-z0-9]{22})")


def _parse_spotify_ids(raw: str) -> list[str]:
    """Parse 1..50 comma-separated 22-char Spotify album IDs (or open.spotify.com/album/... URLs)."""
    seen: set[str] = set()
    out: list[str] = []
    for part in raw.split(","):
        token = part.strip()
        if not token:
            continue
        if m := _SPOTIFY_URL_RE.search(token):
            sid = m.group(1)
        elif _SPOTIFY_ID_RE.fullmatch(token):
            sid = token
        else:
            raise HTTPException(422, f"invalid Spotify album ID {token!r}: expected 22 base62 characters")
        if sid not in seen:
            seen.add(sid)
            out.append(sid)
    if not out:
        raise HTTPException(422, "give at least one valid 22-character Spotify album ID")
    if len(out) > 50:
        raise HTTPException(422, "at most 50 Spotify album IDs per request")
    return out


def _albums_by_spotify_id(raw_ids: str) -> dict[str, Any]:
    """Resolve 1..50 Spotify album IDs to matching vinyl albums via catalog.album_spotify_id."""
    ids = _parse_spotify_ids(raw_ids)
    try:
        with _conn() as conn:
            rows = conn.execute(
                f"""select asi.spotify_id, asi.source, {ALBUM_COLS}
                      from catalog.album_spotify_id asi
                      join catalog.album a on a.id = asi.album_id
                     where asi.spotify_id = any(%s)
                     order by asi.spotify_id, a.vinyl_versions desc, a.year nulls last, a.id""",
                (ids,),
            ).fetchall()
    except psycopg.errors.UndefinedTable:
        rows = []
    grouped: dict[str, list[dict]] = {}
    for r in rows:
        grouped.setdefault(r["spotify_id"], []).append(r)
    results = []
    for sid in ids:
        hits = grouped.get(sid, [])
        results.append({
            "spotify_id": sid,
            "albums": [_album_card(h, link_source=h["source"]) for h in hits[:10]],
        })
    matched = sum(1 for r in results if r["albums"])
    telemetry.record_result_count(matched)
    return {"query": {"spotify_id": ids}, "count": matched, "results": results}


def _parse_isrcs(raw: str) -> list[str]:
    """Parse 1..50 comma-separated ISRCs (dashes/spaces ignored, uppercased, deduplicated in order)."""
    seen: set[str] = set()
    out: list[str] = []
    for part in raw.split(","):
        code = re.sub(r"[\s-]+", "", part).upper()
        if not code:
            continue
        if not _ISRC_RE.fullmatch(code):
            raise HTTPException(422, f"invalid ISRC {part.strip()!r}: expected 12 characters like USUM71502498")
        if code not in seen:
            seen.add(code)
            out.append(code)
    if not out:
        raise HTTPException(422, "give at least one valid 12-character ISRC")
    if len(out) > 50:
        raise HTTPException(422, "at most 50 ISRCs per request")
    return out


def _albums_by_isrc(raw_isrcs: str) -> dict[str, Any]:
    """Resolve 1..50 song ISRCs to matching vinyl albums via catalog.album_isrc."""
    codes = _parse_isrcs(raw_isrcs)
    with _conn() as conn:
        rows = conn.execute(
            f"""select ai.isrc, ai.recording_gid, ai.track_title, {ALBUM_COLS}
                  from catalog.album_isrc ai
                  join catalog.album a on a.id = ai.album_id
                 where ai.isrc = any(%s)
                 order by ai.isrc, a.vinyl_versions desc, a.year nulls last, a.id""",
            (codes,),
        ).fetchall()
    grouped: dict[str, list[dict]] = {}
    for r in rows:
        grouped.setdefault(r["isrc"], []).append(r)
    results = []
    for code in codes:
        hits = grouped.get(code, [])
        results.append({
            "isrc": code,
            "recording_mbid": str(hits[0]["recording_gid"]) if hits else None,
            "track_title": hits[0]["track_title"] if hits else None,
            "albums": [_album_card(h) for h in hits[:10]],
        })
    matched = sum(1 for r in results if r["albums"])
    telemetry.record_result_count(matched)
    return {"query": {"isrc": codes}, "count": matched, "results": results}


def _barcode_pressing_rows(conn: psycopg.Connection, variants: list[str]) -> list[dict]:
    if not variants:
        return []
    return conn.execute(
        """with hits as (
               select release_id, 'discogs' as source from discogs.release_identifier
                where type = 'Barcode' and value_normalized = any(%(v)s)
               union
               select p.release_id, 'musicbrainz' from musicbrainz.release r
                 join catalog.pressing p on p.mb_release = r.gid
                where r.barcode_normalized = any(%(v)s))
           select p.*, array_agg(distinct h.source) as barcode_source
             from hits h join catalog.pressing p using (release_id)
            group by p.release_id
            order by p.year nulls last, p.release_id
            limit 500""", {"v": variants}).fetchall()


def _albums_by_barcode(barcode: str) -> dict[str, Any]:
    """Barcode -> album(s), each with its matching pressings. 99.2% of barcodes land on one album."""
    if not 8 <= len(re.sub(r"\D", "", barcode)) <= 14:
        raise HTTPException(422, "a barcode has 8 to 14 digits (UPC-A has 12, EAN-13 has 13)")
    variants = barcode_variants(barcode)
    barcode_fallback: str | None = None
    with _conn() as conn:
        rows = _barcode_pressing_rows(conn, variants)
        if not rows and (fb := barcode_wea_fallback_variants(barcode)):
            rows = _barcode_pressing_rows(conn, fb)
            if rows:
                barcode_fallback = "upc_check_digit"
        by_album: dict[str, list[dict]] = {}
        for r in rows:
            by_album.setdefault(r["album_id"], []).append(r)
        cards = {a["id"]: a for a in conn.execute(
            f"select {ALBUM_COLS} from catalog.album a where a.id = any(%s)", (list(by_album),)).fetchall()}
    albums_out = []
    for album_id, ps in sorted(by_album.items(), key=lambda kv: -len(kv[1])):
        card = cards.get(album_id)
        if not card:
            continue
        albums_out.append(_album_card(card, pressings={
            "matched": len(ps), "of_vinyl_versions": card["vinyl_versions"],
            "items": [_pressing_row(r) | {"barcode_source": r["barcode_source"]} for r in ps],
        }))
    if not albums_out:
        match = "none"
    elif len(albums_out) > 1:
        match = "several_albums"
    else:
        match = "one_pressing" if albums_out[0]["pressings"]["matched"] == 1 else "one_album"
    out: dict[str, Any] = {"query": {"barcode": barcode}, "match": match, "count": len(albums_out), "albums": albums_out}
    if barcode_fallback:
        out["barcode_fallback"] = barcode_fallback
    telemetry.record_result_count(len(albums_out))
    return out


@app.get(
    "/v1/albums/match",
    tags=["Albums"],
    summary="Batch match albums",
    description=(
        "Resolve up to 25 album queries in a single read-only request. Each `q` item can be artist + title text "
        "(e.g. `Tame Impala Currents`) or `barcode:<digits>` for exact UPC/EAN lookup. Designed for playlists and "
        "library sync without N+1 round-trips."
    ),
)
def match_albums(
    q: list[str] = Query(..., min_length=1, max_length=25, description="Up to 25 queries ('Artist Title' or 'barcode:012345678901')"),
    per_query: int = Query(3, ge=1, le=5, description="Max candidate albums returned per query"),
) -> dict[str, Any]:
    """Batch-resolve up to 25 text or barcode queries over one database connection."""
    cleaned: list[tuple[int, str, str, str]] = []  # (idx, raw, mode, value)
    for idx, raw in enumerate(q):
        s = raw.strip()
        if s.lower().startswith("barcode:"):
            bc = re.sub(r"\D", "", s[8:])
            if not 8 <= len(bc) <= 14:
                raise HTTPException(422, f"query[{idx}] barcode must have 8 to 14 digits")
            cleaned.append((idx, s, "barcode", bc))
        else:
            if len(s) < 2:
                raise HTTPException(422, f"query[{idx}] must have at least 2 non-space characters")
            if len(s) > 200:
                raise HTTPException(422, f"query[{idx}] must be at most 200 characters")
            cleaned.append((idx, s, "text", s))

    results: list[dict[str, Any]] = [
        {"query": raw, "mode": mode, "albums": []} for _, raw, mode, _ in cleaned
    ]
    text_items = [(idx, val) for idx, _, mode, val in cleaned if mode == "text"]
    bc_items = [(idx, val) for idx, _, mode, val in cleaned if mode == "barcode"]

    with _conn() as conn:
        if bc_items:
            primary_variants: dict[int, list[str]] = {idx: barcode_variants(bc) for idx, bc in bc_items}
            all_primary = list(dict.fromkeys(v for vs in primary_variants.values() for v in vs))
            rows_by_norm: dict[str, list[dict]] = {}
            for r in _batch_barcode_rows(conn, all_primary):
                rows_by_norm.setdefault(r["matched_norm"], []).append(r)

            matched_by_idx: dict[int, list[dict]] = {}
            missing_bc: list[tuple[int, str]] = []
            for idx, bc in bc_items:
                seen_rel: set[int] = set()
                hits_for_idx: list[dict] = []
                for v in primary_variants[idx]:
                    for r in rows_by_norm.get(v, ()):
                        if r["release_id"] not in seen_rel:
                            seen_rel.add(r["release_id"])
                            hits_for_idx.append(r)
                if hits_for_idx:
                    matched_by_idx[idx] = hits_for_idx
                else:
                    missing_bc.append((idx, bc))

            if missing_bc:
                fb_variants: dict[int, list[str]] = {
                    idx: fb for idx, bc in missing_bc if (fb := barcode_wea_fallback_variants(bc))
                }
                all_fb = list(dict.fromkeys(v for vs in fb_variants.values() for v in vs))
                if all_fb:
                    fb_by_norm: dict[str, list[dict]] = {}
                    for r in _batch_barcode_rows(conn, all_fb):
                        fb_by_norm.setdefault(r["matched_norm"], []).append(r)
                    for idx, vs in fb_variants.items():
                        seen_rel = set()
                        hits_for_idx = []
                        for v in vs:
                            for r in fb_by_norm.get(v, ()):
                                if r["release_id"] not in seen_rel:
                                    seen_rel.add(r["release_id"])
                                    hits_for_idx.append(r)
                        if hits_for_idx:
                            matched_by_idx[idx] = hits_for_idx

            top_ids_by_idx: dict[int, list[str]] = {}
            all_album_ids: list[str] = []
            for idx, rows in matched_by_idx.items():
                counts: dict[str, int] = {}
                for r in rows:
                    counts[r["album_id"]] = counts.get(r["album_id"], 0) + 1
                top_ids = [aid for aid, _ in sorted(counts.items(), key=lambda kv: -kv[1])[:per_query]]
                top_ids_by_idx[idx] = top_ids
                all_album_ids.extend(top_ids)

            if all_album_ids:
                unique_aids = list(dict.fromkeys(all_album_ids))
                cards = {a["id"]: a for a in conn.execute(
                    f"select {ALBUM_COLS} from catalog.album a where a.id = any(%s)", (unique_aids,)).fetchall()}
                for idx, top_ids in top_ids_by_idx.items():
                    results[idx]["albums"] = [_album_card(cards[aid], score=1.0) for aid in top_ids if aid in cards]

        if text_items:
            with conn.transaction():
                conn.execute("set local pg_trgm.word_similarity_threshold = 0.5")
                rows = conn.execute(
                    f"""select inp.pos, m.*
                          from unnest(%(qs)s::text[]) with ordinality as inp(raw_q, pos)
                          left join lateral (
                            select {ALBUM_COLS},
                                   word_similarity(inp.raw_q, a.search_text) as score,
                                   {ALBUM_SEARCH_RANK_SQL} as rank
                              from catalog.album a,
                                   lateral (select trim(regexp_replace(inp.raw_q, '\\mthe\\M\\s*', '', 'g')) as q,
                                                   trim(regexp_replace(a.search_text, '\\mthe\\M\\s*', '', 'g')) as t) n
                             where inp.raw_q <%% a.search_text
                             order by rank desc
                             limit %(per_query)s
                          ) m on true
                         order by inp.pos, m.rank desc nulls last""",
                    {"qs": [val.lower() for _, val in text_items], "per_query": per_query},
                ).fetchall()
            for r in rows:
                if not r["id"]:
                    continue
                orig_idx = text_items[r["pos"] - 1][0]
                results[orig_idx]["albums"].append(_album_card(r, score=round(r["score"], 2)))

    telemetry.record_result_count(sum(1 for r in results if r["albums"]))
    return {"count": len(results), "results": results}


VALID_RELEASE_TYPES = frozenset({"album", "single", "ep", "other"})


@app.get(
    "/v1/albums/discover",
    tags=["Albums"],
    summary="Discover vinyl albums",
    description=(
        "Browse the vinyl catalog without a search string. Sort by `popular` (most vinyl pressings in the catalog) "
        "or `recent` (newest release years first), optionally filtered by `type` (`album`, `single`, `ep`, `other`), "
        "`genre`, `style`, `year_min`, `year_max`, and `has_cover` (verified Cover Art Archive front cover). "
        "CDN-cacheable and backed by partial indexes."
    ),
)
def discover_albums(
    sort: Literal["popular", "recent"] = Query("popular", description="popular (most vinyl pressings) or recent (newest releases)"),
    type: list[str] = Query([], description="filter by release type(s): album, single, ep, other (matches any)"),
    genre: list[str] = Query([], description="filter by Discogs genre(s), e.g. Jazz, Electronic (matches any)"),
    style: list[str] = Query([], description="filter by Discogs style(s), e.g. Hard Bop, Shoegaze (matches any)"),
    year_min: int | None = Query(None, ge=1880, le=2100),
    year_max: int | None = Query(None, ge=1880, le=2100),
    has_cover: bool = Query(True, description="require a verified Cover Art Archive front cover"),
    limit: int = Query(25, ge=1, le=100),
    offset: int = Query(0, ge=0, le=5000),
) -> dict[str, Any]:
    """Browse vinyl albums by catalog popularity, recency, release type, genre, style, and release-year range."""
    if year_min is not None and year_max is not None and year_min > year_max:
        raise HTTPException(422, "year_min cannot be greater than year_max")

    clean_types = [p.strip().lower() for item in type for p in item.split(",") if p.strip()]
    invalid_types = [t for t in clean_types if t not in VALID_RELEASE_TYPES]
    if invalid_types:
        raise HTTPException(422, f"invalid type(s): {', '.join(invalid_types)}; expected album, single, ep, or other")
    clean_types = list(dict.fromkeys(clean_types))

    clean_genres = [p.strip() for item in genre for p in item.split(",") if p.strip()][:10]
    clean_styles = [p.strip() for item in style for p in item.split(",") if p.strip()][:10]

    where: list[str] = []
    params: dict[str, Any] = {"limit": limit, "offset": offset}
    if has_cover:
        where.append("a.cover_image_id is not null")
    if len(clean_types) == 1:
        where.append("a.release_type = %(release_type)s")
        params["release_type"] = clean_types[0]
    elif len(clean_types) > 1:
        where.append("a.release_type = any(%(release_types)s::text[])")
        params["release_types"] = clean_types
    if sort == "recent":
        where.append("a.year is not null")
        where.append("a.year <= extract(year from now())::int + 1")
        if not clean_genres and not clean_styles:
            where.append("a.vinyl_versions >= 2")
    if clean_genres:
        where.append("a.genres && %(genres)s::text[]")
        params["genres"] = clean_genres
    if clean_styles:
        where.append("a.styles && %(styles)s::text[]")
        params["styles"] = clean_styles
    if year_min is not None:
        where.append("a.year >= %(year_min)s")
        params["year_min"] = year_min
    if year_max is not None:
        where.append("a.year <= %(year_max)s")
        params["year_max"] = year_max

    filt = ("where " + " and ".join(where)) if where else ""
    order = "a.year desc, a.vinyl_versions desc, a.id" if sort == "recent" else "a.vinyl_versions desc, a.id"

    with _conn() as conn:
        rows = conn.execute(
            f"""select {ALBUM_COLS}
                  from catalog.album a
                 {filt}
                 order by {order}
                 limit %(limit)s offset %(offset)s""",
            params,
        ).fetchall()

    applied_filters = {
        k: v
        for k, v in dict(
            type=clean_types or None,
            genre=clean_genres or None,
            style=clean_styles or None,
            year_min=year_min,
            year_max=year_max,
            has_cover=has_cover,
        ).items()
        if v is not None
    }
    telemetry.record_result_count(len(rows))
    return {
        "sort": sort,
        "filters": applied_filters,
        "count": len(rows),
        "limit": limit,
        "offset": offset,
        "albums": [_album_card(r, styles=r["styles"]) for r in rows],
    }


class BarcodeBatchRequest(BaseModel):
    barcodes: list[str] = Field(..., min_length=1, max_length=100, description="1 to 100 UPC/EAN barcodes")
    include_pressings: bool = Field(True, description="include matched pressing items per album (same contract as GET /v1/albums?barcode=)")


def _batch_barcode_rows(conn: psycopg.Connection, all_variants: list[str], max_per_variant: int = 200) -> list[dict]:
    if not all_variants:
        return []
    return conn.execute(
        """with hits as (
               select value_normalized as matched_norm, release_id, 'discogs' as source
                 from discogs.release_identifier
                where type = 'Barcode' and value_normalized = any(%(v)s)
               union
               select r.barcode_normalized as matched_norm, p.release_id, 'musicbrainz' as source
                 from musicbrainz.release r
                 join catalog.pressing p on p.mb_release = r.gid
                where r.barcode_normalized = any(%(v)s)
           ),
           grouped as (
               select h.matched_norm, p.*, array_agg(distinct h.source) as barcode_source,
                      row_number() over (partition by h.matched_norm order by p.year nulls last, p.release_id) as rn
                 from hits h
                 join catalog.pressing p using (release_id)
                group by h.matched_norm, p.release_id
           )
           select * from grouped
            where rn <= %(lim)s
            order by year nulls last, release_id""",
        {"v": all_variants, "lim": max_per_variant},
    ).fetchall()


@app.post(
    "/v1/barcodes/batch",
    tags=["Albums"],
    summary="Batch look up barcodes (pressing-aware)",
    description=(
        "Resolve 1 to 100 UPC/EAN barcodes in a single request and one set-based database pass. "
        "Returns per-barcode `match` specificity (`one_pressing`, `one_album`, `several_albums`, `none`), "
        "1980s WEA 11/12-digit check-digit fallback metadata, and (when `include_pressings=true`) the matched pressings "
        "per album—designed for rapid multi-sleeve scanning and unknown-barcode rechecks without burning rate-limit tokens."
    ),
)
def batch_barcodes(req: BarcodeBatchRequest) -> dict[str, Any]:
    """Set-based pressing-aware lookup of up to 100 barcodes."""
    parsed: list[tuple[str, list[str], list[str]]] = []
    direct_pool: set[str] = set()
    for idx, raw in enumerate(req.barcodes):
        digits = re.sub(r"\D", "", raw)
        if not 8 <= len(digits) <= 14:
            raise HTTPException(422, f"barcodes[{idx}] must have 8 to 14 digits (UPC-A has 12, EAN-13 has 13)")
        variants = barcode_variants(raw)
        fb = barcode_wea_fallback_variants(raw)
        direct_pool.update(variants)
        parsed.append((raw, variants, fb))

    with _conn() as conn:
        direct_rows = _batch_barcode_rows(conn, sorted(direct_pool))
        by_norm: dict[str, list[dict]] = {}
        for r in direct_rows:
            by_norm.setdefault(r["matched_norm"], []).append(r)

        # Collect WEA check-digit fallback variants only for inputs that missed on Pass 1
        fb_pool: set[str] = set()
        for _, variants, fb in parsed:
            if not any(v in by_norm for v in variants) and fb:
                fb_pool.update(fb)

        fb_by_norm: dict[str, list[dict]] = {}
        if fb_pool:
            for r in _batch_barcode_rows(conn, sorted(fb_pool)):
                fb_by_norm.setdefault(r["matched_norm"], []).append(r)

        # Map each input barcode to its deduplicated pressing rows and gather all needed album IDs
        per_input: list[tuple[str, list[dict], str | None]] = []
        album_ids: set[str] = set()
        for raw, variants, fb in parsed:
            seen_rel: dict[int, dict] = {}
            fallback_used: str | None = None
            for v in variants:
                for r in by_norm.get(v, ()):
                    seen_rel.setdefault(r["release_id"], r)
            if not seen_rel and fb:
                for v in fb:
                    for r in fb_by_norm.get(v, ()):
                        seen_rel.setdefault(r["release_id"], r)
                if seen_rel:
                    fallback_used = "upc_check_digit"
            rows_for_bc = sorted(seen_rel.values(), key=lambda r: (r["year"] is None, r["year"] or 0, r["release_id"]))
            for r in rows_for_bc:
                album_ids.add(r["album_id"])
            per_input.append((raw, rows_for_bc, fallback_used))

        cards: dict[str, dict] = {}
        if album_ids:
            cards = {
                a["id"]: a
                for a in conn.execute(
                    f"select {ALBUM_COLS} from catalog.album a where a.id = any(%s)",
                    (list(album_ids),),
                ).fetchall()
            }

    results: list[dict[str, Any]] = []
    matched_count = 0
    for raw, rows_for_bc, fallback_used in per_input:
        by_album: dict[str, list[dict]] = {}
        for r in rows_for_bc:
            by_album.setdefault(r["album_id"], []).append(r)
        albums_out = []
        for album_id, ps in sorted(by_album.items(), key=lambda kv: -len(kv[1])):
            card = cards.get(album_id)
            if not card:
                continue
            extra: dict[str, Any] = {}
            if req.include_pressings:
                extra["pressings"] = {
                    "matched": len(ps),
                    "of_vinyl_versions": card["vinyl_versions"],
                    "items": [_pressing_row(r) | {"barcode_source": r["barcode_source"]} for r in ps],
                }
            else:
                extra["pressings_matched"] = len(ps)
            albums_out.append(_album_card(card, **extra))

        if not albums_out:
            match = "none"
        elif len(albums_out) > 1:
            match = "several_albums"
        else:
            first_ps_count = len(by_album[albums_out[0]["id"]])
            match = "one_pressing" if first_ps_count == 1 else "one_album"
        if match != "none":
            matched_count += 1

        entry: dict[str, Any] = {
            "barcode": raw,
            "match": match,
            "count": len(albums_out),
            "albums": albums_out,
        }
        if fallback_used:
            entry["barcode_fallback"] = fallback_used
        results.append(entry)

    telemetry.record_result_count(matched_count)
    return {"count": len(results), "matched": matched_count, "results": results}


class AlbumBatchRequest(BaseModel):
    ids: list[StrictStr | StrictInt] = Field(
        ...,
        min_length=1,
        max_length=100,
        description="1 to 100 Open Vinyl album IDs (m…, g…, r…) or integer Discogs master IDs",
    )
    include: list[Literal["tracklist"]] = Field(
        default_factory=list,
        description="optional expansions to include per album (e.g. ['tracklist'])",
    )


@app.post(
    "/v1/albums/batch",
    tags=["Albums"],
    summary="Batch get albums by ID",
    description=(
        "Fetch 1 to 100 vinyl albums in a single set-based request by Open Vinyl album ID (`m…`, `g…`, `r…`) "
        "or integer Discogs master ID (normalized to `m<id>`). Returns partial results cleanly (`found` + `not_found`) "
        "without failing the batch on missing IDs. Pass `include: ['tracklist']` to embed each album's main vinyl tracklist."
    ),
)
def batch_albums(req: AlbumBatchRequest) -> dict[str, Any]:
    """Set-based lookup of up to 100 albums by Open Vinyl ID or Discogs master ID."""
    seen: set[str] = set()
    unique_ids: list[str] = []
    for raw in req.ids:
        aid = _normalize_album_id(raw)
        if aid not in seen:
            seen.add(aid)
            unique_ids.append(aid)

    want_tracklist = "tracklist" in set(req.include)
    with _conn() as conn:
        album_rows = conn.execute(
            f"select {ALBUM_COLS} from catalog.album a where a.id = any(%s)",
            (unique_ids,),
        ).fetchall()
        by_id = {r["id"]: r for r in album_rows}

        found_ids = [aid for aid in unique_ids if aid in by_id]
        sp_map: dict[str, str] = {}
        if found_ids:
            try:
                sp_rows = conn.execute(
                    """select distinct on (album_id) album_id, spotify_id
                         from catalog.album_spotify_id
                        where album_id = any(%s)
                        order by album_id, (source = 'release_group_url') desc, spotify_id""",
                    (found_ids,),
                ).fetchall()
                sp_map = {r["album_id"]: r["spotify_id"] for r in sp_rows}
            except psycopg.errors.UndefinedTable:
                sp_map = {}

        tracks_by_rel: dict[int, list[dict[str, Any]]] = {}
        if want_tracklist and found_ids:
            main_ids = sorted({by_id[aid]["main_release_id"] for aid in found_ids if by_id[aid].get("main_release_id")})
            if main_ids:
                for t in conn.execute(
                    """select release_id, side_pos, title, duration
                         from discogs.release_track
                        where release_id = any(%s)
                        order by release_id, position""",
                    (main_ids,),
                ).fetchall():
                    tracks_by_rel.setdefault(t["release_id"], []).append(
                        {"position": t["side_pos"], "title": t["title"], "duration": t["duration"]}
                    )

    found: list[dict[str, Any]] = []
    not_found: list[str] = []
    for aid in unique_ids:
        a = by_id.get(aid)
        if not a:
            not_found.append(aid)
            continue
        spotify_id = sp_map.get(aid)
        main_id = a.get("main_release_id")
        item: dict[str, Any] = {
            **_album_card(a, styles=a["styles"]),
            "kind": a["kind"],
            "artist_ids": a.get("artist_ids") or [],
            "main_release": main_id and f"/v1/pressings/{main_id}",
            "ids": {
                "discogs_master": a["discogs_master_id"],
                "musicbrainz_release_group": a["mb_release_group"] and str(a["mb_release_group"]),
                "musicbrainz_release_group_source": a["mb_release_group_source"],
                "wikidata": a["wikidata_qid"],
                "spotify": spotify_id,
            },
            "links": {
                "discogs": a["discogs_master_id"] and f"https://www.discogs.com/master/{a['discogs_master_id']}",
                "musicbrainz": a["mb_release_group"] and f"https://musicbrainz.org/release-group/{a['mb_release_group']}",
                "wikipedia": a["enwiki_url"],
                "spotify": spotify_id and f"https://open.spotify.com/album/{spotify_id}",
            },
            "pressings": f"/v1/albums/{aid}/pressings",
        }
        if want_tracklist:
            item["tracklist_release_id"] = main_id
            item["tracklist"] = tracks_by_rel.get(main_id, []) if main_id else []
        found.append(item)

    telemetry.record_result_count(len(found))
    return {"requested": len(unique_ids), "count": len(found), "found": found, "not_found": not_found}


@app.get("/v1/albums/{album_id}", tags=["Albums"], summary='Get an album',
          description='One album with its `release_type` (`album`, `single`, `ep`, `other`), IDs in other catalogs (Discogs master, MusicBrainz release group, Spotify album ID), links (`links.spotify`), genres, retina covers (`cover` / `cover_lg`), and how its pressings were grouped into it.\n\nPass `include=tracklist` to embed the main vinyl pressing tracklist in the same response without a second round-trip.\n\nAlbum IDs: `m<id>` is a Discogs master, `g<id>` is a group Open Vinyl made from pressings with the same artist and title, `r<id>` is a release with only one version.')
def album(
    album_id: str,
    include: list[str] = Query([], description="optional expansions, e.g. 'tracklist'"),
) -> dict[str, Any]:
    includes = {p.strip().lower() for item in include for p in item.split(",") if p.strip()}
    want_tracklist = "tracklist" in includes
    with _conn() as conn:
        a = conn.execute(f"select {ALBUM_COLS} from catalog.album a where a.id = %s", (album_id,)).fetchone()
        if not a:
            raise HTTPException(404, f"no album {album_id}")
        # Ensure main_release points to an actual vinyl pressing (Discogs masters often point to a CD).
        main_id = a["main_release_id"]
        if main_id and not conn.execute("select 1 from catalog.pressing where release_id = %s", (main_id,)).fetchone():
            fallback = conn.execute(
                """select release_id from catalog.pressing
                    where album_id = %s
                    order by (mb_release is not null) desc, year nulls last, release_id
                    limit 1""", (album_id,)).fetchone()
            main_id = fallback["release_id"] if fallback else None
        links = conn.execute(
            """select album_link, count(*) as n, min(album_confidence) as confidence, min(album_reason) as reason
                 from catalog.pressing where album_id = %s group by 1 order by 2 desc""", (album_id,)).fetchall()
        sp_row = conn.execute(
            """select spotify_id from catalog.album_spotify_id
                where album_id = %s
                order by (source = 'release_group_url') desc, spotify_id
                limit 1""", (album_id,)).fetchone()
        spotify_id = sp_row["spotify_id"] if sp_row else None
        tracks: list[dict] = []
        if want_tracklist and main_id:
            tracks = conn.execute(
                "select side_pos, title, duration from discogs.release_track where release_id = %s order by position",
                (main_id,),
            ).fetchall()
    out: dict[str, Any] = {
        **_album_card(a),
        "kind": a["kind"],
        "artist_ids": a.get("artist_ids") or [],
        "styles": a["styles"], "wikidata_genres": a["wikidata_genres"],
        "main_release": main_id and f"/v1/pressings/{main_id}",
        "ids": {"discogs_master": a["discogs_master_id"], "musicbrainz_release_group": a["mb_release_group"] and str(a["mb_release_group"]),
                "musicbrainz_release_group_source": a["mb_release_group_source"], "wikidata": a["wikidata_qid"],
                "spotify": spotify_id},
        "links": {
            "discogs": a["discogs_master_id"] and f"https://www.discogs.com/master/{a['discogs_master_id']}",
            "musicbrainz": a["mb_release_group"] and f"https://musicbrainz.org/release-group/{a['mb_release_group']}",
            "wikipedia": a["enwiki_url"],
            "spotify": spotify_id and f"https://open.spotify.com/album/{spotify_id}",
        },
        # How the pressings were attached to this album: by Discogs, or by our grouping rules.
        "membership": [{"link": l["album_link"], "pressings": l["n"], "confidence": l["confidence"],
                        "example_reason": l["reason"]} for l in links],
        "pressings": f"/v1/albums/{album_id}/pressings",
    }
    if want_tracklist:
        out["tracklist_release_id"] = main_id
        out["tracklist"] = [{"position": t["side_pos"], "title": t["title"], "duration": t["duration"]} for t in tracks]
    return out


@app.get("/v1/albums/{album_id}/pressings", tags=["Albums"], summary="List an album's pressings",
          description='The album\'s vinyl pressings, filtered by any combination of country, year, label, format, plant, catalog number, matrix/runout etching, and colored vinyl flags. `facets` gives the count for each remaining value, so an app can ask the question that narrows the list the most ("Which country does the back say?").')
def album_pressings(
    album_id: str,
    country: str | None = None,
    year: int | None = None,
    label: str | None = Query(None, description="exact label name, as listed in the label facet"),
    format: list[str] = Query([], description="format descriptions that must all apply, e.g. LP, Reissue"),
    plant: str | None = Query(None, description="pressing plant, as listed in the plant facet"),
    catno: str | None = None,
    runout: str | None = Query(None, description="any fragment of a matrix / runout etching (min 2 alphanumeric chars)"),
    colored: bool | None = Query(None, description="true for colored vinyl pressings, false for standard/unspecified"),
    color: str | None = Query(None, min_length=2, max_length=40, description="color keyword in format text, e.g. 'blue', 'splatter', 'clear'"),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    """Pressings of one album, with facet counts over the filtered set.

    Facets are what an app needs to let someone narrow down (by country, year, label,
    format, plant, catno, runout and color). Which question to ask next is up to the app.
    """
    where, params = ["p.album_id = %(album)s"], {"album": album_id}
    if country:
        where.append("p.country = %(country)s"); params["country"] = country
    if year:
        where.append("p.year = %(year)s"); params["year"] = year
    if label:
        where.append("%(label)s = any(p.labels)"); params["label"] = label
    if format:
        where.append("p.descriptions @> %(format)s"); params["format"] = format
    if plant:
        where.append("%(plant)s = any(p.plants)"); params["plant"] = plant
    if catno:
        where.append("exists (select 1 from unnest(p.catnos) c where upper(regexp_replace(c, '[^[:alnum:]]', '', 'g')) = %(catno)s)")
        params["catno"] = norm_code(catno)
    if runout:
        rq = norm_code(runout)
        if len(rq) < 2:
            raise HTTPException(422, "runout must have at least 2 letters or digits")
        where.append(
            "exists (select 1 from discogs.release_identifier ri "
            "where ri.release_id = p.release_id and ri.type = 'Matrix / Runout' "
            "and ri.value_normalized like '%%' || %(runout)s || '%%')"
        )
        params["runout"] = rq
    if colored is True:
        where.append("p.format_text ~* %(color_re)s")
        params["color_re"] = COLOR_WORDS_PATTERN
    elif colored is False:
        where.append("(p.format_text is null or p.format_text !~* %(color_re)s)")
        params["color_re"] = COLOR_WORDS_PATTERN
    color_clean: str | None = None
    if color is not None:
        color_clean = color.strip()
        if len(color_clean) < 2:
            raise HTTPException(422, "color must have at least 2 non-space characters")
        where.append(r"p.format_text ilike %(color_like)s escape '\'")
        params["color_like"] = f"%{_escape_like(color_clean)}%"
    filt = " and ".join(where)

    with _conn() as conn:
        if not conn.execute("select 1 from catalog.album where id = %s", (album_id,)).fetchone():
            raise HTTPException(404, f"no album {album_id}")
        # Materialize the filtered pressing set once per request and compute total + all 5 facets in a single SQL query.
        facet_unions = []
        for name, col in FACETS.items():
            if col in ("labels", "descriptions", "plants"):
                facet_unions.append(
                    f"""(select '{name}' as facet, v::text as value, count(distinct release_id) as n
                           from filtered, lateral unnest({col}) as v
                          where v is not null
                          group by v
                          order by n desc, v
                          limit 30)"""
                )
            else:
                facet_unions.append(
                    f"""(select '{name}' as facet, {col}::text as value, count(distinct release_id) as n
                           from filtered
                          where {col} is not null
                          group by {col}
                          order by n desc, {col}
                          limit 30)"""
                )
        facet_sql = " union all ".join(facet_unions)
        summary_rows = conn.execute(
            f"""with filtered as materialized (
                    select p.release_id, p.country, p.year, p.labels, p.descriptions, p.plants
                      from catalog.pressing p
                     where {filt}
                )
                select '__total__' as facet, null::text as value, count(*)::bigint as n from filtered
                union all
                {facet_sql}""",
            params,
        ).fetchall()
        total = 0
        facets: dict[str, list[dict]] = {name: [] for name in FACETS}
        for sr in summary_rows:
            if sr["facet"] == "__total__":
                total = int(sr["n"])
            else:
                val: Any = int(sr["value"]) if sr["facet"] == "year" and sr["value"] is not None else sr["value"]
                facets[sr["facet"]].append({"value": val, "count": int(sr["n"])})
        rows = conn.execute(
            f"""select p.*, (select count(*) from cover_art_archive.cover_art ca join musicbrainz.release mr
                               on mr.id = ca.release where mr.gid = p.mb_release) as images
                  from catalog.pressing p where {filt}
                 order by p.year nulls last, p.country, p.release_id limit %(limit)s offset %(offset)s""",
            {**params, "limit": limit, "offset": offset}).fetchall()
    return {
        "album": album_id,
        "filters": {k: v for k, v in dict(country=country, year=year, label=label, format=format or None,
                                           plant=plant, catno=catno, runout=runout, colored=colored,
                                           color=color_clean).items() if v is not None},
        "total": total, "limit": limit, "offset": offset,
        "facets": facets,
        "pressings": [_pressing_row(r) for r in rows],
    }


def _label_items(r: dict) -> list[dict[str, Any]]:
    names = r.get("labels") or []
    catnos = r.get("catnos") or []
    ids = r.get("label_ids") or []
    out: list[dict[str, Any]] = []
    for i, (n, c) in enumerate(zip(names, catnos)):
        item: dict[str, Any] = {"name": n, "catno": c}
        if i < len(ids) and ids[i] is not None:
            item["id"] = ids[i]
        out.append(item)
    return out


def _pressing_flags_compact(r: dict) -> dict[str, Any]:
    desc = set(r.get("descriptions") or [])
    text = r.get("format_text") or ""
    color = COLOR_WORDS.search(text)
    return {
        "limited": "Limited Edition" in desc,
        "numbered": "Numbered" in desc,
        "promo": "Promo" in desc,
        "test_pressing": "Test Pressing" in desc,
        "reissue": "Reissue" in desc,
        "colored_vinyl": bool(color),
        "color_text": text if color else None,
    }


def _pressing_row(r: dict) -> dict:
    return {
        "id": r["release_id"], "artist": _clean_artist(r["artist"]), "title": r["title"],
        "country": r["country"], "year": r["year"], "released": r["released"],
        "label": _label_items(r),
        "format": r["descriptions"], "format_text": r["format_text"], "plants": r["plants"],
        "has_barcode": r["has_barcode"], "runouts": r["runout_count"],
        "images": r.get("images", 0),
        "album": {"id": r["album_id"], "link": r["album_link"], "confidence": r["album_confidence"]},
        "url": f"/v1/pressings/{r['release_id']}",
    }


# --------------------------------------------------------------------------- identify

@app.post("/v1/identify", tags=["Identify"], summary='Identify an album from a cover photo',
          description='Upload a photo of the front cover; get back the albums whose cover looks most like it, with a similarity score. The photo is processed in memory and never stored.\n\nA cover identifies the album, not the pressing: most pressings share artwork. Keep the cover upright, since a sideways photo scores much lower. Use a barcode when there is one; it is far more reliable.')
async def identify(photo: UploadFile = File(..., description="photo of the front cover"),
                   k: int = Query(5, ge=1, le=25)) -> dict[str, Any]:
    """Cover photo -> album candidates. Picking the pressing comes after, via /v1/albums/{id}/pressings."""
    if not IDENTIFY_ENABLED:
        raise HTTPException(503, "Photo identification isn't available on this server yet. Look the record up by "
                                 "barcode (GET /v1/albums?barcode=) or by artist and title (GET /v1/albums?q=).")
    raw = await photo.read(MAX_PHOTO_BYTES + 1)
    if len(raw) > MAX_PHOTO_BYTES:
        raise HTTPException(413, f"photo exceeds {MAX_PHOTO_BYTES // (1024 * 1024)} MB limit")
    from openvinyl import covers  # needs the optional `embed` extra

    hits = covers.similar_albums(raw, k)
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

@app.get("/v1/search", tags=["Identify"], summary='Find pressings by code',
          description='Codes read off a record (barcode, catalog number, or any part of the runout etching) return candidate pressings, each with its album, a score, and which fields matched. Add `label`, `country`, `artist` or `title` to re-rank. `note` says when several pressings tie and what would separate them.\n\nFor artist and title alone, use `GET /v1/albums?q=`.')
def search(
    barcode: str | None = Query(None, max_length=64, description="as printed; spaces and dashes are fine"),
    catno: str | None = Query(None, max_length=200, description="catalog number, e.g. 'SMAS-11163'"),
    runout: str | None = Query(None, max_length=200, description="any part of a matrix / runout etching"),
    label: str | None = Query(None, max_length=200, description="confirms a catno or barcode"),
    artist: str | None = Query(None, max_length=200, description="re-ranks code matches"),
    title: str | None = Query(None, max_length=200, description="re-ranks code matches"),
    country: str | None = Query(None, max_length=100),
    year: int | None = Query(None, ge=1880, le=2100),
    limit: int = Query(10, ge=1, le=50),
) -> dict[str, Any]:
    """Codes read off a record -> pressings, each with its album. For text, use /v1/albums."""
    if not any([barcode, catno, runout]):
        raise HTTPException(400, "give a barcode, catno or runout; for artist/title use /v1/albums?q=")
    if runout and not barcode and not catno and len(norm_code(runout)) < 4:
        raise HTTPException(422, "runout must have at least 4 letters or digits (shorter marks like 'SST' are too common)")

    with _conn() as conn:
        cands: dict[int, dict[str, float]] = {}

        def add(rows: list[dict], field: str) -> None:
            for r in rows:
                cands.setdefault(r["release_id"], {})[field] = float(r.get("score") or 1.0)

        if barcode and (variants := barcode_variants(barcode)):
            bc_rows = conn.execute(
                """select distinct release_id from (
                       select release_id from discogs.release_identifier
                        where type = 'Barcode' and value_normalized = any(%(v)s)
                       union
                       select p.release_id from musicbrainz.release r
                         join catalog.pressing p on p.mb_release = r.gid
                        where r.barcode_normalized = any(%(v)s)
                   ) h limit 500""", {"v": variants}).fetchall()
            if not bc_rows and (fb := barcode_wea_fallback_variants(barcode)):
                bc_rows = conn.execute(
                    """select distinct release_id from (
                           select release_id from discogs.release_identifier
                            where type = 'Barcode' and value_normalized = any(%(v)s)
                           union
                           select p.release_id from musicbrainz.release r
                             join catalog.pressing p on p.mb_release = r.gid
                            where r.barcode_normalized = any(%(v)s)
                       ) h limit 500""", {"v": fb}).fetchall()
            add(bc_rows, "barcode")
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
            telemetry.record_result_count(0)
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
        telemetry.record_result_count(len(out))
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

class PressingBatchRequest(BaseModel):
    ids: list[StrictInt] = Field(..., min_length=1, max_length=100, description="1 to 100 Discogs release IDs")
    include: list[Literal["tracklist", "identifiers", "manufacturing", "derived"]] = Field(
        default_factory=list,
        description="optional extra fields to include per pressing ('tracklist', 'identifiers', 'manufacturing', 'derived')",
    )


@app.post(
    "/v1/pressings/batch",
    tags=["Pressings"],
    summary="Batch get pressings by Discogs release ID",
    description=(
        "Fetch 1 to 100 vinyl pressings in a single set-based database pass by Discogs release ID. "
        "Returns partial results cleanly (`found` + `not_found`) with normalized pressing fields, parent album metadata "
        "(genres, styles, release_type, cover art URLs), and color/edition flags—ideal for importing or enriching "
        "Discogs collections and CSV exports without N+1 calls.\n\n"
        "Default responses stay compact; pass `include` with any of `tracklist`, `identifiers`, `manufacturing`, "
        "or `derived` to embed deep fields in the same round-trip."
    ),
)
def batch_pressings(req: PressingBatchRequest) -> dict[str, Any]:
    """Set-based lookup of up to 100 pressings by Discogs release ID."""
    seen: set[int] = set()
    unique_ids: list[int] = []
    for idx, rid in enumerate(req.ids):
        if rid <= 0:
            raise HTTPException(422, f"ids[{idx}] must be a positive Discogs release ID")
        if rid not in seen:
            seen.add(rid)
            unique_ids.append(rid)

    includes = set(req.include)
    want_tracklist = "tracklist" in includes
    want_identifiers = "identifiers" in includes
    want_manufacturing = "manufacturing" in includes
    want_derived = "derived" in includes

    with _conn() as conn:
        pressing_rows = conn.execute(
            "select * from catalog.pressing where release_id = any(%s)",
            (unique_ids,),
        ).fetchall()
        by_rel = {r["release_id"]: r for r in pressing_rows}
        found_rel_ids = [rid for rid in unique_ids if rid in by_rel]

        album_ids = sorted({by_rel[rid]["album_id"] for rid in found_rel_ids})
        album_map: dict[str, dict] = {}
        if album_ids:
            album_map = {
                a["id"]: a
                for a in conn.execute(
                    f"select {ALBUM_COLS} from catalog.album a where a.id = any(%s)",
                    (album_ids,),
                ).fetchall()
            }

        tracks_map: dict[int, list[dict[str, Any]]] = {}
        if want_tracklist and found_rel_ids:
            for t in conn.execute(
                """select release_id, side_pos, title, duration
                     from discogs.release_track
                    where release_id = any(%s)
                    order by release_id, position""",
                (found_rel_ids,),
            ).fetchall():
                tracks_map.setdefault(t["release_id"], []).append(
                    {"position": t["side_pos"], "title": t["title"], "duration": t["duration"]}
                )

        idents_map: dict[int, list[dict[str, Any]]] = {}
        mb_barcode_map: dict[str, str] = {}
        if want_identifiers and found_rel_ids:
            for i in conn.execute(
                """select release_id, type, value, description
                     from discogs.release_identifier
                    where release_id = any(%s)
                    order by release_id, position""",
                (found_rel_ids,),
            ).fetchall():
                idents_map.setdefault(i["release_id"], []).append(i)
            mb_gids = sorted({by_rel[rid]["mb_release"] for rid in found_rel_ids if by_rel[rid].get("mb_release")})
            if mb_gids:
                for m in conn.execute(
                    "select gid, barcode from musicbrainz.release where gid = any(%s) and barcode is not null",
                    (mb_gids,),
                ).fetchall():
                    mb_barcode_map[str(m["gid"])] = m["barcode"]

        mfg_map: dict[int, list[dict[str, Any]]] = {}
        if want_manufacturing and found_rel_ids:
            for m in conn.execute(
                """select release_id, entity_type_name as role, name, company_id as id
                     from discogs.release_company
                    where release_id = any(%s)
                      and entity_type_name in ('Pressed By','Mastered At','Lacquer Cut At',
                            'Manufactured By','Plated By','Made By','Printed By','Distributed By')
                   union all
                   select release_id, role, name, artist_id as id
                     from discogs.release_credit
                    where release_id = any(%s)
                      and (role ilike '%%lacquer cut%%' or role ilike '%%mastered by%%')""",
                (found_rel_ids, found_rel_ids),
            ).fetchall():
                mfg_map.setdefault(m["release_id"], []).append(
                    {"role": m["role"], "name": m["name"], "discogs_id": m["id"]}
                )

        derived_map: dict[int, list[dict[str, Any]]] = {}
        if want_derived and found_rel_ids:
            for d in conn.execute(
                """select release_id, field, value, rule_id, round(confidence::numeric, 3)::float as confidence, detail
                     from derived.pressing_value
                    where release_id = any(%s)
                    order by release_id, field""",
                (found_rel_ids,),
            ).fetchall():
                derived_map.setdefault(d["release_id"], []).append(
                    {
                        "field": d["field"],
                        "value": d["value"],
                        "rule": d["rule_id"],
                        "confidence": d["confidence"],
                        **({"detail": d["detail"]} if d["detail"] else {}),
                    }
                )

    found: list[dict[str, Any]] = []
    not_found: list[int] = []
    for rid in unique_ids:
        p = by_rel.get(rid)
        if not p:
            not_found.append(rid)
            continue
        a = album_map.get(p["album_id"])
        mb_gid = str(p["mb_release"]) if p.get("mb_release") else None
        entry: dict[str, Any] = {
            **_pressing_row(p),
            "album": (
                {
                    **_album_card(a, styles=a["styles"]),
                    "link": p["album_link"],
                    "confidence": p["album_confidence"],
                }
                if a
                else {"id": p["album_id"], "link": p["album_link"], "confidence": p["album_confidence"]}
            ),
            "ids": {
                "discogs_release": rid,
                "discogs_master": a["discogs_master_id"] if a else None,
                "musicbrainz_release": mb_gid,
            },
            "flags": _pressing_flags_compact(p),
            "links": {
                "discogs": f"https://www.discogs.com/release/{rid}",
                "musicbrainz": f"https://musicbrainz.org/release/{mb_gid}" if mb_gid else None,
            },
        }
        if want_tracklist:
            entry["tracklist"] = tracks_map.get(rid, [])
        if want_identifiers:
            idents = idents_map.get(rid, [])
            barcodes = [i["value"] for i in idents if i["type"] == "Barcode"]
            mb_bc = mb_barcode_map.get(mb_gid) if mb_gid else None
            extra_barcodes = [mb_bc] if (mb_bc and not barcodes) else []
            entry["identifiers"] = {
                "barcodes": barcodes + extra_barcodes,
                "barcode_source": "discogs" if barcodes else ("musicbrainz" if extra_barcodes else None),
                "runouts": [{"value": i["value"], "where": i["description"]} for i in idents if i["type"] == "Matrix / Runout"],
                "other": [
                    {"type": i["type"], "value": i["value"], "where": i["description"]}
                    for i in idents
                    if i["type"] not in ("Barcode", "Matrix / Runout")
                ],
            }
        if want_manufacturing:
            entry["manufacturing"] = mfg_map.get(rid, [])
        if want_derived:
            entry["derived"] = derived_map.get(rid, [])
        found.append(entry)

    telemetry.record_result_count(len(found))
    return {"requested": len(unique_ids), "count": len(found), "found": found, "not_found": not_found}


@app.get("/v1/pressings/{release_id}", tags=["Pressings"], summary='Get a pressing',
          description='Everything known about one pressing, merged from all sources: labels and catalog numbers, formats, identifiers (barcodes, runouts), manufacturing credits, flags (limited, colored vinyl, run size), tracklist, images, conflicts between sources, `derived` values with the rule that produced each one, pending contributions, and provenance. The ID is the Discogs release ID.')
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
            """select distinct on (mr.id) mr.id, mr.gid, mr.barcode, mr.barcode_normalized,
                      (select name from musicbrainz.release_status s where s.id = mr.status) as status,
                      (select name from musicbrainz.release_packaging p where p.id = mr.packaging) as packaging
                 from musicbrainz.release mr
                where mr.gid = %s
                   or mr.id in (select x.mb_id from musicbrainz.discogs_xref x
                                 where x.mb_entity = 'release' and x.discogs_entity = 'release' and x.discogs_id = %s)
                order by mr.id""", (p["mb_release"], release_id)).fetchall()
        images = (
            conn.execute(
                """select ca.id, at.name as type, mr.gid
                     from cover_art_archive.cover_art ca
                     join musicbrainz.release mr on mr.id = ca.release
                     left join cover_art_archive.cover_art_type t on t.id = ca.id
                     left join cover_art_archive.art_type at on at.id = t.type_id
                    where ca.release = any(%s) order by ca.release, ca.ordering""",
                ([m["id"] for m in mb],),
            ).fetchall()
            if mb
            else []
        )
        wd: list[dict] = []
        derived = conn.execute("""select field, value, rule_id, round(confidence::numeric, 3)::float as confidence, detail
                                    from derived.pressing_value where release_id = %s order by field""",
                               (release_id,)).fetchall()
        pending = conn.execute("""select field, count(*) as n from contrib.submission
                                   where release_id = %s and status = 'pending' group by field""", (release_id,)).fetchall()

    barcodes = [i["value"] for i in idents if i["type"] == "Barcode"]
    conflicts = [{"field": "barcode", "discogs": barcodes, "musicbrainz": m["barcode"], "mb_release": str(m["gid"])}
                 for m in mb if m["barcode_normalized"] and barcodes and not any(
                     re.sub(r"\D", "", b).lstrip("0") == re.sub(r"\D", "", m["barcode"]).lstrip("0") for b in barcodes)]
    extra_barcodes = sorted({m["barcode"] for m in mb if m["barcode"] and not barcodes})

    image_list = [{"type": i["type"], "of": "this pressing", "url": _caa(i["gid"], i["id"]),
                   "thumb_500": _caa(i["gid"], i["id"], 500),
                   "thumb_250": _caa(i["gid"], i["id"], 250)} for i in images]
    if not image_list and a and a["cover_image_id"]:
        # No pressing-level images: show the album's cover, labelled so nobody mistakes it for this pressing.
        image_list = [{"type": "Front", "of": "album (another pressing)", "url": _caa(a["cover_mb_release"], a["cover_image_id"]),
                       "thumb_500": _caa(a["cover_mb_release"], a["cover_image_id"], 500),
                       "thumb_250": _caa(a["cover_mb_release"], a["cover_image_id"], 250)}]
    elif not image_list and a and a.get("mb_release_group"):
        image_list = [{"type": "Front", "of": "album (release group)", "url": _caa_rg(a["mb_release_group"], 1200),
                       "thumb_500": _caa_rg(a["mb_release_group"], 500),
                       "thumb_250": _caa_rg(a["mb_release_group"], 250)}]

    raw_notes = raw["notes"] if raw else None
    raw_dump = str(raw["dump_date"]) if raw and raw.get("dump_date") is not None else None
    raw_quality = raw["data_quality"] if raw else None

    return {
        "id": release_id,
        "album": (
            {**_album_card(a), "link": p["album_link"], "confidence": p["album_confidence"], "reason": p["album_reason"]}
            if a
            else None
        ),
        "ids": {"discogs_release": release_id, "musicbrainz_releases": [str(m["gid"]) for m in mb],
                "wikidata": [w["qid"] for w in wd]},
        "artist": _clean_artist(p["artist"]), "title": p["title"],
        "label": _label_items(p),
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
        "flags": _flags(formats, raw_notes),
        "tracklist": [{"position": t["side_pos"], "title": t["title"], "duration": t["duration"]} for t in tracks],
        "images": image_list,
        "links": {"discogs": f"https://www.discogs.com/release/{release_id}",
                  "musicbrainz": [f"https://musicbrainz.org/release/{m['gid']}" for m in mb]},
        # Filled from other fields by a tested rule; only for fields the sources leave empty.
        "derived": [{"field": d["field"], "value": d["value"], "rule": d["rule_id"], "confidence": d["confidence"],
                     **({"detail": d["detail"]} if d["detail"] else {})} for d in derived],
        "pending_submissions": {r["field"]: r["n"] for r in pending},
        "conflicts": conflicts,
        "provenance": {
            "discogs": {"dump": raw_dump, "data_quality": raw_quality, "license": "CC0"},
            "musicbrainz": {"linked": len(mb), "link_source": p.get("mb_release_source"), "license": "CC0"} if mb else None,
            "images": "links to the Cover Art Archive; images are not CC0 and are not stored",
            "derived": "rules and their measured precision: GET /v1/derived/rules",
        },
        "notes": raw_notes,
    }


RUN_SIZE_EXPLICIT = re.compile(
    r"\b(\d{1,3}(?:[,.]\d{3})*|\d{2,6})\s*(?:copies|units|numbered copies|hand[- ]numbered copies|pressed)\b"
    r"|(?:limited(?: edition)?|edition|run|pressing)\s+(?:of|to)\s+(\d{1,3}(?:[,.]\d{3})*|\d{2,6})\b(?!\s*(?:g\b|gr\b|grams?\b|rpm\b|\"|in(?:ch)?\b|cm\b|mm\b|oz\b|k?hz\b))",
    re.I,
)


def _parse_run_size(notes: str | None) -> dict[str, Any] | None:
    if not notes:
        return None
    for m in RUN_SIZE_EXPLICIT.finditer(notes):
        raw_num = m.group(1) or m.group(2)
        n = int(re.sub(r"\D", "", raw_num))
        if not (10 <= n <= 1_000_000):
            continue
        # Guard against years like "edition of 1978" when no explicit "copies"/"units" follows.
        if m.group(2) and 1940 <= n <= 2035 and not re.search(r"\b(copies|units)\b", notes[m.end(): m.end() + 20], re.I):
            continue
        return {
            "copies": n,
            "evidence": notes[max(0, m.start() - 30): m.end() + 30].strip(),
            "source": "discogs notes, parsed",
        }
    return None


def _flags(formats: list[dict], notes: str | None) -> dict:
    desc = {d for f in formats for d in (f["descriptions"] or [])}
    texts = " ".join(f["text"] or "" for f in formats)
    color = COLOR_WORDS.search(texts)
    return {
        "limited": "Limited Edition" in desc, "numbered": "Numbered" in desc,
        "promo": "Promo" in desc, "test_pressing": "Test Pressing" in desc, "reissue": "Reissue" in desc,
        "colored_vinyl": bool(color), "color_text": texts if color else None,
        "run_size": _parse_run_size(notes),
    }


# --------------------------------------------------------------------------- artists & labels

def _artist_card(r: dict, **extra: Any) -> dict[str, Any]:
    return {
        "id": r["id"],
        "name": r.get("name_clean") or _clean_artist(r["name"]),
        "album_count": r["album_count"],
        "pressing_count": r["pressing_count"],
        **extra,
        "url": f"/v1/artists/{r['id']}",
        "albums": f"/v1/artists/{r['id']}/albums",
    }


def _label_card(r: dict, **extra: Any) -> dict[str, Any]:
    return {
        "id": r["id"],
        "name": r.get("name_clean") or _clean_artist(r["name"]),
        "pressing_count": r["pressing_count"],
        **extra,
        "url": f"/v1/labels/{r['id']}",
        "pressings": f"/v1/labels/{r['id']}/pressings",
    }


def _missing_index_503(kind: str) -> HTTPException:
    return HTTPException(
        status_code=503,
        detail=f"The vinyl {kind} index is not built on this server yet. Run `openvinyl migrate && openvinyl build-catalog`.",
        headers={"Retry-After": "60"},
    )


@app.get(
    "/v1/artists",
    tags=["Artists"],
    summary="Search vinyl artists",
    description="Search artists who have at least one vinyl album in the catalog, ranked by name similarity and album count.",
)
def search_artists(
    q: str = Query(..., min_length=2, max_length=200, description="artist name"),
    limit: int = Query(20, ge=1, le=100),
) -> dict[str, Any]:
    q_clean = q.strip()
    if len(q_clean) < 2:
        raise HTTPException(422, "q must have at least 2 non-space characters")
    try:
        with _conn() as conn, conn.transaction():
            conn.execute("set local pg_trgm.word_similarity_threshold = 0.5")
            rows = conn.execute(
                """select ar.id, ar.name, ar.name_clean, ar.album_count, ar.pressing_count,
                          word_similarity(%(q)s, ar.search_text) as score,
                          word_similarity(%(q)s, ar.search_text) + 0.3 * similarity(%(q)s, ar.search_text)
                            + 0.05 * ln(1 + ar.album_count) as rank
                     from catalog.artist ar
                    where %(q)s <%% ar.search_text
                    order by rank desc, ar.id
                    limit %(limit)s""",
                {"q": q_clean.lower(), "limit": limit},
            ).fetchall()
    except psycopg.errors.UndefinedTable:
        raise _missing_index_503("artist") from None
    telemetry.record_result_count(len(rows))
    return {"query": q_clean, "count": len(rows), "artists": [_artist_card(r, score=round(r["score"], 2)) for r in rows]}


@app.get(
    "/v1/artists/{artist_id}",
    tags=["Artists"],
    summary="Get a vinyl artist",
    description="One artist with total vinyl album count, total pressing count, Discogs link, and album traversal URL. The ID is the Discogs artist ID.",
)
def get_artist(artist_id: int) -> dict[str, Any]:
    if artist_id <= 0:
        raise HTTPException(422, "artist_id must be a positive integer")
    try:
        with _conn() as conn:
            ar = conn.execute(
                "select id, name, name_clean, album_count, pressing_count, urls from catalog.artist where id = %s",
                (artist_id,),
            ).fetchone()
    except psycopg.errors.UndefinedTable:
        raise _missing_index_503("artist") from None
    if not ar:
        raise HTTPException(404, f"no vinyl artist {artist_id}")
    return {
        **_artist_card(ar),
        "urls": ar.get("urls") or [],
        "ids": {"discogs_artist": ar["id"]},
        "links": {"discogs": f"https://www.discogs.com/artist/{ar['id']}"},
    }


@app.get(
    "/v1/artists/{artist_id}/albums",
    tags=["Artists"],
    summary="List an artist's vinyl albums",
    description=(
        "Cursor-paginated list of an artist's vinyl albums, filterable by `type` (`album`, `single`, `ep`, `other`), "
        "`genre`, `year_min`, and `year_max`, and sortable by `popular` (most vinyl pressings), `year_desc`, or `year_asc`."
    ),
)
def artist_albums(
    artist_id: int,
    sort: Literal["popular", "year_desc", "year_asc"] = Query("popular"),
    type: list[str] = Query([], description="filter by release type(s): album, single, ep, other"),
    genre: list[str] = Query([], description="filter by Discogs genre(s), e.g. Jazz, Rock"),
    year_min: int | None = Query(None, ge=1880, le=2100),
    year_max: int | None = Query(None, ge=1880, le=2100),
    limit: int = Query(25, ge=1, le=100),
    cursor: str | None = Query(None, description="opaque cursor from the previous response's `next_cursor`"),
) -> dict[str, Any]:
    if artist_id <= 0:
        raise HTTPException(422, "artist_id must be a positive integer")
    if year_min is not None and year_max is not None and year_min > year_max:
        raise HTTPException(422, "year_min cannot be greater than year_max")

    clean_types = [p.strip().lower() for item in type for p in item.split(",") if p.strip()]
    invalid_types = [t for t in clean_types if t not in VALID_RELEASE_TYPES]
    if invalid_types:
        raise HTTPException(422, f"invalid type(s): {', '.join(invalid_types)}; expected album, single, ep, or other")
    clean_types = list(dict.fromkeys(clean_types))
    clean_genres = [p.strip() for item in genre for p in item.split(",") if p.strip()][:10]

    where = ["a.artist_ids @> array[%(artist_id)s]::bigint[]"]
    params: dict[str, Any] = {"artist_id": artist_id, "limit_plus": limit + 1}
    has_filters = False
    if len(clean_types) == 1:
        where.append("a.release_type = %(release_type)s")
        params["release_type"] = clean_types[0]
        has_filters = True
    elif len(clean_types) > 1:
        where.append("a.release_type = any(%(release_types)s::text[])")
        params["release_types"] = clean_types
        has_filters = True
    if clean_genres:
        where.append("a.genres && %(genres)s::text[]")
        params["genres"] = clean_genres
        has_filters = True
    if year_min is not None:
        where.append("a.year >= %(year_min)s")
        params["year_min"] = year_min
        has_filters = True
    if year_max is not None:
        where.append("a.year <= %(year_max)s")
        params["year_max"] = year_max
        has_filters = True

    base_filt = " and ".join(where)
    cursor_where: list[str] = []
    if cursor:
        c = _decode_cursor(cursor)
        v = c.get("v")
        if c.get("s") != sort or not isinstance(c.get("id"), str) or not isinstance(v, int) or isinstance(v, bool):
            raise HTTPException(422, "cursor does not match sort order or is malformed")
        params["c_id"] = c["id"]
        params["c_v"] = v
        if sort == "popular":
            cursor_where.append("(a.vinyl_versions < %(c_v)s or (a.vinyl_versions = %(c_v)s and a.id > %(c_id)s))")
        else:
            y = c.get("y")
            if not isinstance(y, int) or isinstance(y, bool):
                raise HTTPException(422, "cursor is malformed")
            params["c_y"] = y
            if sort == "year_desc":
                cursor_where.append(
                    "(coalesce(a.year, -1) < %(c_y)s "
                    "or (coalesce(a.year, -1) = %(c_y)s and (a.vinyl_versions < %(c_v)s "
                    "or (a.vinyl_versions = %(c_v)s and a.id > %(c_id)s))))"
                )
            else:
                cursor_where.append(
                    "(coalesce(a.year, 9999) > %(c_y)s "
                    "or (coalesce(a.year, 9999) = %(c_y)s and (a.vinyl_versions < %(c_v)s "
                    "or (a.vinyl_versions = %(c_v)s and a.id > %(c_id)s))))"
                )

    full_filt = " and ".join(where + cursor_where)
    if sort == "year_desc":
        order = "coalesce(a.year, -1) desc, a.vinyl_versions desc, a.id asc"
    elif sort == "year_asc":
        order = "coalesce(a.year, 9999) asc, a.vinyl_versions desc, a.id asc"
    else:
        order = "a.vinyl_versions desc, a.id asc"

    try:
        with _conn() as conn:
            ar = conn.execute(
                "select id, name, name_clean, album_count, pressing_count from catalog.artist where id = %s",
                (artist_id,),
            ).fetchone()
            if not ar:
                raise HTTPException(404, f"no vinyl artist {artist_id}")
            if has_filters:
                total = conn.execute(f"select count(*) as n from catalog.album a where {base_filt}", params).fetchone()["n"]
            else:
                total = ar["album_count"]
            rows = conn.execute(
                f"""select {ALBUM_COLS}
                      from catalog.album a
                     where {full_filt}
                     order by {order}
                     limit %(limit_plus)s""",
                params,
            ).fetchall()
    except psycopg.errors.UndefinedTable:
        raise _missing_index_503("artist") from None

    has_more = len(rows) > limit
    page = rows[:limit]
    next_cursor: str | None = None
    if has_more and page:
        last = page[-1]
        payload: dict[str, Any] = {"s": sort, "v": int(last["vinyl_versions"]), "id": last["id"]}
        if sort == "year_desc":
            payload["y"] = int(last["year"]) if last["year"] is not None else -1
        elif sort == "year_asc":
            payload["y"] = int(last["year"]) if last["year"] is not None else 9999
        next_cursor = _encode_cursor(payload)

    applied_filters = {
        k: v
        for k, v in dict(
            type=clean_types or None,
            genre=clean_genres or None,
            year_min=year_min,
            year_max=year_max,
        ).items()
        if v is not None
    }
    telemetry.record_result_count(len(page))
    return {
        "artist": _artist_card(ar),
        "sort": sort,
        "filters": applied_filters,
        "total": total,
        "count": len(page),
        "limit": limit,
        "has_more": has_more,
        "next_cursor": next_cursor,
        "albums": [_album_card(r, styles=r["styles"]) for r in page],
    }


@app.get(
    "/v1/labels",
    tags=["Labels"],
    summary="Search vinyl labels",
    description="Search record labels with at least one vinyl pressing in the catalog, ranked by name similarity and pressing count.",
)
def search_labels(
    q: str = Query(..., min_length=2, max_length=200, description="record label name, e.g. 'Blue Note'"),
    limit: int = Query(20, ge=1, le=100),
) -> dict[str, Any]:
    q_clean = q.strip()
    if len(q_clean) < 2:
        raise HTTPException(422, "q must have at least 2 non-space characters")
    try:
        with _conn() as conn, conn.transaction():
            conn.execute("set local pg_trgm.word_similarity_threshold = 0.5")
            rows = conn.execute(
                """select l.id, l.name, l.name_clean, l.pressing_count, l.parent_label_id, l.parent_label_name,
                          word_similarity(%(q)s, l.search_text) as score,
                          word_similarity(%(q)s, l.search_text) + 0.3 * similarity(%(q)s, l.search_text)
                            + 0.05 * ln(1 + l.pressing_count) as rank
                     from catalog.label l
                    where %(q)s <%% l.search_text
                    order by rank desc, l.id
                    limit %(limit)s""",
                {"q": q_clean.lower(), "limit": limit},
            ).fetchall()
    except psycopg.errors.UndefinedTable:
        raise _missing_index_503("label") from None
    telemetry.record_result_count(len(rows))
    return {"query": q_clean, "count": len(rows), "labels": [_label_card(r, score=round(r["score"], 2)) for r in rows]}


@app.get(
    "/v1/labels/{label_id}",
    tags=["Labels"],
    summary="Get a vinyl label",
    description="One record label with total vinyl pressing count, parent label, sublabels, Discogs link, and pressings traversal URL. The ID is the Discogs label ID.",
)
def get_label(label_id: int) -> dict[str, Any]:
    if label_id <= 0:
        raise HTTPException(422, "label_id must be a positive integer")
    try:
        with _conn() as conn:
            lab = conn.execute(
                """select id, name, name_clean, parent_label_id, parent_label_name, pressing_count, urls
                     from catalog.label where id = %s""",
                (label_id,),
            ).fetchone()
            if not lab:
                raise HTTPException(404, f"no vinyl label {label_id}")
            subs = conn.execute(
                """select id, name_clean, pressing_count
                     from catalog.label
                    where parent_label_id = %s
                    order by pressing_count desc, id
                    limit 50""",
                (label_id,),
            ).fetchall()
    except psycopg.errors.UndefinedTable:
        raise _missing_index_503("label") from None
    parent = (
        {
            "id": lab["parent_label_id"],
            "name": _clean_artist(lab["parent_label_name"]),
            "url": f"/v1/labels/{lab['parent_label_id']}",
        }
        if lab.get("parent_label_id")
        else None
    )
    return {
        **_label_card(lab),
        "parent_label": parent,
        "sublabels": [
            {"id": s["id"], "name": s["name_clean"], "pressing_count": s["pressing_count"], "url": f"/v1/labels/{s['id']}"}
            for s in subs
        ],
        "urls": lab.get("urls") or [],
        "ids": {"discogs_label": lab["id"]},
        "links": {"discogs": f"https://www.discogs.com/label/{lab['id']}"},
    }


@app.get(
    "/v1/labels/{label_id}/pressings",
    tags=["Labels"],
    summary="List a label's vinyl pressings",
    description=(
        "Cursor-paginated list of vinyl pressings released on a label, filterable by `country`, `year`, `year_min`, "
        "`year_max`, `format`, `colored`, and `color`, and sortable by `year_asc`, `year_desc`, or `id`."
    ),
)
def label_pressings(
    label_id: int,
    country: str | None = None,
    year: int | None = Query(None, ge=1880, le=2100),
    year_min: int | None = Query(None, ge=1880, le=2100),
    year_max: int | None = Query(None, ge=1880, le=2100),
    format: list[str] = Query([], description="format descriptions that must all apply, e.g. LP, Reissue"),
    colored: bool | None = Query(None, description="true for colored vinyl pressings, false for standard/unspecified"),
    color: str | None = Query(None, min_length=2, max_length=40, description="color keyword in format text, e.g. 'blue', 'splatter'"),
    sort: Literal["year_asc", "year_desc", "id"] = Query("year_asc"),
    limit: int = Query(50, ge=1, le=100),
    cursor: str | None = Query(None, description="opaque cursor from the previous response's `next_cursor`"),
) -> dict[str, Any]:
    if label_id <= 0:
        raise HTTPException(422, "label_id must be a positive integer")
    if year_min is not None and year_max is not None and year_min > year_max:
        raise HTTPException(422, "year_min cannot be greater than year_max")

    where = [
        "exists (select 1 from discogs.release_label rl where rl.release_id = p.release_id and rl.label_id = %(label_id)s)"
    ]
    params: dict[str, Any] = {"label_id": label_id, "limit_plus": limit + 1}
    has_filters = False
    if country:
        where.append("p.country = %(country)s")
        params["country"] = country
        has_filters = True
    if year is not None:
        where.append("p.year = %(year)s")
        params["year"] = year
        has_filters = True
    if year_min is not None:
        where.append("p.year >= %(year_min)s")
        params["year_min"] = year_min
        has_filters = True
    if year_max is not None:
        where.append("p.year <= %(year_max)s")
        params["year_max"] = year_max
        has_filters = True
    if format:
        where.append("p.descriptions @> %(format)s")
        params["format"] = format
        has_filters = True
    if colored is True:
        where.append("p.format_text ~* %(color_re)s")
        params["color_re"] = COLOR_WORDS_PATTERN
        has_filters = True
    elif colored is False:
        where.append("(p.format_text is null or p.format_text !~* %(color_re)s)")
        params["color_re"] = COLOR_WORDS_PATTERN
        has_filters = True
    color_clean: str | None = None
    if color is not None:
        color_clean = color.strip()
        if len(color_clean) < 2:
            raise HTTPException(422, "color must have at least 2 non-space characters")
        where.append(r"p.format_text ilike %(color_like)s escape '\'")
        params["color_like"] = f"%{_escape_like(color_clean)}%"
        has_filters = True

    base_filt = " and ".join(where)
    cursor_where: list[str] = []
    if cursor:
        c = _decode_cursor(cursor)
        cid = c.get("id")
        if c.get("s") != sort or not isinstance(cid, int) or isinstance(cid, bool):
            raise HTTPException(422, "cursor does not match sort order or is malformed")
        params["c_id"] = cid
        if sort == "id":
            cursor_where.append("p.release_id > %(c_id)s")
        else:
            y = c.get("y")
            if not isinstance(y, int) or isinstance(y, bool):
                raise HTTPException(422, "cursor is malformed")
            params["c_y"] = y
            if sort == "year_desc":
                cursor_where.append(
                    "(coalesce(p.year, -1) < %(c_y)s "
                    "or (coalesce(p.year, -1) = %(c_y)s and p.release_id > %(c_id)s))"
                )
            else:
                cursor_where.append(
                    "(coalesce(p.year, 9999) > %(c_y)s "
                    "or (coalesce(p.year, 9999) = %(c_y)s and p.release_id > %(c_id)s))"
                )

    full_filt = " and ".join(where + cursor_where)
    if sort == "year_desc":
        order = "coalesce(p.year, -1) desc, p.release_id asc"
    elif sort == "id":
        order = "p.release_id asc"
    else:
        order = "coalesce(p.year, 9999) asc, p.release_id asc"

    try:
        with _conn() as conn:
            lab = conn.execute(
                "select id, name, name_clean, pressing_count from catalog.label where id = %s",
                (label_id,),
            ).fetchone()
            if not lab:
                raise HTTPException(404, f"no vinyl label {label_id}")
            if has_filters:
                total = conn.execute(f"select count(*) as n from catalog.pressing p where {base_filt}", params).fetchone()["n"]
            else:
                total = lab["pressing_count"]
            rows = conn.execute(
                f"""select p.*
                      from catalog.pressing p
                     where {full_filt}
                     order by {order}
                     limit %(limit_plus)s""",
                params,
            ).fetchall()
    except psycopg.errors.UndefinedTable:
        raise _missing_index_503("label") from None

    has_more = len(rows) > limit
    page = rows[:limit]
    next_cursor: str | None = None
    if has_more and page:
        last = page[-1]
        payload: dict[str, Any] = {"s": sort, "id": int(last["release_id"])}
        if sort == "year_desc":
            payload["y"] = int(last["year"]) if last["year"] is not None else -1
        elif sort == "year_asc":
            payload["y"] = int(last["year"]) if last["year"] is not None else 9999
        next_cursor = _encode_cursor(payload)

    applied_filters = {
        k: v
        for k, v in dict(
            country=country,
            year=year,
            year_min=year_min,
            year_max=year_max,
            format=format or None,
            colored=colored,
            color=color_clean,
        ).items()
        if v is not None
    }
    telemetry.record_result_count(len(page))
    return {
        "label": _label_card(lab),
        "sort": sort,
        "filters": applied_filters,
        "total": total,
        "count": len(page),
        "limit": limit,
        "has_more": has_more,
        "next_cursor": next_cursor,
        "pressings": [_pressing_row(r) for r in page],
    }


# --------------------------------------------------------------------------- derived + contributions

@app.get("/v1/derived/rules", tags=["Data quality"], summary='List derived-field rules',
          description='How derived values are made (speed from size, pressing plant from runout marks, earliest year, ...) and how well each rule tested on the latest build: values added, rows tested, precision, and holdout precision.')
def derived_rules() -> dict[str, Any]:
    """Each rule with its metrics from the latest derive run."""
    with _conn() as conn:
        rows = conn.execute(
            """select r.id, r.field, r.method, r.description, rr.values_added, rr.tested_on,
                      rr.precision, rr.holdout_precision, rr.note, i.finished_at as built_at
                 from derived.rule r
                 left join lateral (select * from derived.rule_run x where x.rule_id = r.id order by run_id desc limit 1) rr on true
                 left join ops.ingest_run i on i.id = rr.run_id
                order by r.field, r.id""").fetchall()
    return {"rules": rows}


# Fields a submission may set, by target. Values are free text, checked where we know how.
CONTRIB_FIELDS = {
    "pressing": {"barcode", "catno", "label", "country", "year", "runout_a", "runout_b", "runout_c", "runout_d",
                 "speed", "plant", "color", "notes", "album_id"},
    "album": {"title", "artist", "year"},
    "new_pressing": {"pressing"},  # value: JSON object with the fields above
}
SPEEDS = {"33", "33 ⅓", "33 1/3", "45", "78", "16"}


class Contribution(BaseModel):
    target_kind: str = Field(..., examples=["pressing"])
    release_id: int | None = Field(None, examples=[383812])
    album_id: str | None = None
    field: str = Field(..., examples=["runout_b"])
    value: str = Field(..., min_length=1, max_length=2000, examples=["07863-680451 B SNA"])
    submitter: str = Field(..., min_length=3, max_length=100, description="opaque id from your app")
    client: str | None = Field(None, max_length=100)
    evidence: dict[str, Any] = Field(default_factory=dict,
                                     description="facts extracted from a photo, never the photo itself")


def _gtin_ok(digits: str) -> bool:
    """UPC-A / EAN-8 / EAN-13 / GTIN-14 check digit."""
    if len(digits) not in (8, 12, 13, 14):
        return False
    body, check = digits[:-1], int(digits[-1])
    total = sum(int(d) * (3 if i % 2 == 0 else 1) for i, d in enumerate(reversed(body)))
    return (10 - total % 10) % 10 == check


def _contrib_checks(conn: psycopg.Connection, c: Contribution) -> dict[str, Any]:
    """Automatic checks stored with the submission for the reviewer. They never reject on their own,
    except when the target doesn't exist or the value can't be what the field says."""
    checks: dict[str, Any] = {}
    if c.field == "barcode":
        digits = re.sub(r"\D", "", c.value)
        checks["barcode_check_digit_ok"] = _gtin_ok(digits)
        if (decoded := c.evidence.get("barcode_decoded")) is not None:
            checks["photo_barcode_matches"] = re.sub(r"\D", "", str(decoded)).lstrip("0") == digits.lstrip("0")
        variants = barcode_variants(c.value)
        others = conn.execute("""select distinct release_id from discogs.release_identifier
                                  where type = 'Barcode' and value_normalized = any(%s) limit 20""", (variants,)).fetchall()
        ids = [o["release_id"] for o in others]
        checks["already_on_this_pressing"] = c.release_id in ids
        checks["on_other_pressings"] = [i for i in ids if i != c.release_id][:10]
    elif c.field == "catno":
        rows = conn.execute("select catno from discogs.release_label where release_id = %s", (c.release_id,)).fetchall()
        known = [r["catno"] for r in rows if r["catno"]]
        checks["already_on_this_pressing"] = any(norm_code(k) == norm_code(c.value) for k in known)
        checks["source_values"] = known
    elif c.field.startswith("runout_"):
        rows = conn.execute("""select value from discogs.release_identifier
                                where release_id = %s and type = 'Matrix / Runout'""", (c.release_id,)).fetchall()
        known = [r["value"] for r in rows]
        mine = norm_code(c.value)
        checks["already_on_this_pressing"] = any(norm_code(k) == mine for k in known)
        checks["source_values"] = known
        if len(mine) >= 6:
            hits = conn.execute("""select count(distinct release_id) as n from discogs.release_identifier
                                    where type = 'Matrix / Runout' and value_normalized = %s""", (mine,)).fetchone()
            checks["same_runout_on_n_pressings"] = hits["n"]
    elif c.field == "year":
        if not re.fullmatch(r"\d{4}", c.value) or not 1890 <= int(c.value) <= 2100:
            raise HTTPException(422, "year must be a four-digit year")
    elif c.field == "speed":
        checks["known_speed"] = c.value.replace(" RPM", "").strip() in SPEEDS
    elif c.field == "album_id":
        if not conn.execute("select 1 from catalog.album where id = %s", (c.value,)).fetchone():
            raise HTTPException(422, f"no album {c.value}")
    if c.target_kind == "pressing":
        d = conn.execute("select value, rule_id, confidence from derived.pressing_value where release_id = %s and field = %s",
                         (c.release_id, {"plant": "plant", "speed": "speed"}.get(c.field, "-"))).fetchone()
        if d:
            checks["derived_value"] = {"value": d["value"], "rule": d["rule_id"], "agrees": d["value"].lower() == c.value.lower()}
    return checks


@app.post("/v1/contributions", status_code=201, tags=["Contributions"], summary='Submit a contribution',
          description='Submit a missing or corrected value for a pressing or album. It is stored for review and does not change the catalog.\n\nSend facts from a photo in `evidence` (for example `barcode_decoded`), never the photo. Automatic checks run on submit (barcode check digit, whether the value is already known, agreement with derived values) and are returned in `checks`.')
def contribute(c: Contribution) -> dict[str, Any]:
    """Submit a missing or corrected value. It is stored for review and does not change the catalog."""
    if c.target_kind not in CONTRIB_FIELDS:
        raise HTTPException(422, f"target_kind must be one of {sorted(CONTRIB_FIELDS)}")
    if c.field not in CONTRIB_FIELDS[c.target_kind]:
        raise HTTPException(422, f"field for {c.target_kind} must be one of {sorted(CONTRIB_FIELDS[c.target_kind])}")
    if any(k in c.evidence for k in ("image", "photo", "image_base64", "data")):
        raise HTTPException(422, "send facts from the photo (e.g. barcode_decoded), not the photo")
    if len(json.dumps(c.evidence).encode("utf-8")) > MAX_EVIDENCE_BYTES:
        raise HTTPException(422, f"evidence JSON must be under {MAX_EVIDENCE_BYTES // 1024} KB")
    with _conn() as conn:
        if c.target_kind == "pressing":
            if not c.release_id or not conn.execute("select 1 from catalog.pressing where release_id = %s", (c.release_id,)).fetchone():
                raise HTTPException(404, f"no vinyl pressing {c.release_id}")
        elif not c.album_id or not conn.execute("select 1 from catalog.album where id = %s", (c.album_id,)).fetchone():
            raise HTTPException(404, f"no album {c.album_id}")
        dup = conn.execute(
            """select id from contrib.submission where submitter = %s and target_kind = %s
                  and release_id is not distinct from %s and album_id is not distinct from %s
                  and field = %s and value = %s and status = 'pending'""",
            (c.submitter, c.target_kind, c.release_id, c.album_id, c.field, c.value)).fetchone()
        if dup:
            return _submission(conn, dup["id"]) | {"duplicate": True}
        checks = _contrib_checks(conn, c)
        sid = conn.execute(
            """insert into contrib.submission (submitter, client, target_kind, release_id, album_id, field, value, evidence, checks)
               values (%s, %s, %s, %s, %s, %s, %s, %s, %s) returning id""",
            (c.submitter, c.client, c.target_kind, c.release_id, c.album_id, c.field, c.value,
             Jsonb(c.evidence), Jsonb(checks))).fetchone()["id"]
        conn.commit()
        return _submission(conn, sid)


def _submission(conn: psycopg.Connection, sid: int) -> dict[str, Any]:
    row = conn.execute(
        """select s.*, (select count(distinct o.submitter) from contrib.submission o
                         where o.target_kind = s.target_kind and o.release_id is not distinct from s.release_id
                           and o.album_id is not distinct from s.album_id and o.field = s.field and o.value = s.value
                           and o.status in ('pending', 'accepted')) as agreeing_submitters
             from contrib.submission s where s.id = %s""", (sid,)).fetchone()
    if not row:
        raise HTTPException(404, f"no submission {sid}")
    return row


@app.get("/v1/contributions/{sid}", tags=["Contributions"], summary='Get a contribution',
          description='One submission, its automatic checks, its review status, and how many different submitters sent the same value.')
def contribution(sid: int) -> dict[str, Any]:
    with _conn() as conn:
        return _submission(conn, sid)


@app.get("/v1/contributions", tags=["Contributions"], summary='List the review queue', include_in_schema=False,
          dependencies=[Depends(admin.require_admin)],
          description='Submissions by status (default `pending`), most corroborated first. Requires X-Admin-Token.')
def review_queue(
    status: Literal["pending", "accepted", "rejected", "superseded"] = "pending",
    release_id: int | None = None,
    limit: int = Query(50, ge=1, le=500),
) -> dict[str, Any]:
    """Submissions to review, most corroborated first. Protected by OPENVINYL_ADMIN_TOKEN."""
    with _conn() as conn:
        rows = conn.execute(
            """select * from (
                 select s.*, (select count(distinct o.submitter) from contrib.submission o
                               where o.target_kind = s.target_kind and o.release_id is not distinct from s.release_id
                                 and o.album_id is not distinct from s.album_id and o.field = s.field
                                 and o.value = s.value and o.status in ('pending', 'accepted')) as agreeing_submitters
                   from contrib.submission s
                  where s.status = %s and (%s::bigint is null or s.release_id = %s)) q
                order by agreeing_submitters desc, created_at
                limit %s""", (status, release_id, release_id, limit)).fetchall()
    return {"status": status, "count": len(rows), "submissions": rows}


@app.get("/v1/me", tags=["System"], summary="Your key and limits",
         description="Which key you're calling with, its plan's limits, and how many requests it has made today "
                     "(counted within a few seconds). Calls to this endpoint count too.")
def me(request: Request) -> dict[str, Any]:
    caller = getattr(request.state, "caller", None)
    if caller is None or caller.key_id is None:
        return {"authenticated": False, "plan": "anonymous",
                "limits": {"per_minute": caller.per_minute if caller else None, "per_day": caller.per_day if caller else None},
                "note": "No key needed. Anonymous requests are limited per IP address."}
    with _conn() as conn:
        k = conn.execute("""select k.name, k.prefix, k.created_at, d.plan,
                                   coalesce(u.requests, 0) as requests_today, coalesce(u.limited, 0) as limited_today
                              from account.api_key k join account.developer d on d.id = k.developer_id
                              left join account.api_usage u on u.key_id = k.id and u.day = (now() at time zone 'utc')::date
                             where k.id = %s""", (caller.key_id,)).fetchone()
    if not k:
        raise HTTPException(401, "API key is no longer valid.")
    return {"authenticated": True, "key": {"name": k["name"], "prefix": k["prefix"], "created_at": k["created_at"]},
            "plan": k["plan"], "limits": {"per_minute": caller.per_minute, "per_day": caller.per_day},
            "usage_today": {"requests": k["requests_today"], "limited": k["limited_today"]}}


def _fast_table_count(conn: psycopg.Connection, regclass: str) -> int:
    """Instant row estimate from pg_class.reltuples (accurate right after ANALYZE), avoiding multi-GB
    sequential COUNT(*) scans on 4M-8M row serverless Postgres tables."""
    row = conn.execute("select greatest(reltuples::bigint, 0) as n from pg_class where oid = %s::regclass",
                       (regclass,)).fetchone()
    n = int(row["n"]) if row else 0
    if n == 0:
        exact = conn.execute(f"select count(*) as n from {regclass}").fetchone()
        return int(exact["n"]) if exact else 0
    return n


@app.get("/v1/health", tags=["System"], summary='Health and data versions',
          description='Album, pressing and indexed-cover counts, plus the dump date and status of the latest load of each source.')
def health() -> dict[str, Any]:
    with _conn() as conn:
        runs = conn.execute("""select distinct on (source, entity) source, entity, dump_date, status, finished_at,
                                      records_seen, records_kept
                                 from ops.ingest_run order by source, entity, id desc""").fetchall()
        cat_run = next((r for r in runs if r["source"] == "catalog" and r["entity"] == "album+pressing"
                        and r["status"] == "succeeded"), None)
        if cat_run and cat_run.get("records_kept") and cat_run.get("records_seen"):
            albums_n = int(cat_run["records_kept"])
            pressings_n = int(cat_run["records_seen"])
        else:
            albums_n = _fast_table_count(conn, "catalog.album")
            pressings_n = _fast_table_count(conn, "catalog.pressing")
        covers_n = _fast_table_count(conn, "cover.embedding")
    sources = [{k: r[k] for k in ("source", "entity", "dump_date", "status", "finished_at")} for r in runs]
    from datetime import datetime, timezone

    parsed_finishes: list[datetime] = []
    for r in runs:
        fa = r.get("finished_at")
        if isinstance(fa, datetime):
            parsed_finishes.append(fa if fa.tzinfo else fa.replace(tzinfo=timezone.utc))
        elif isinstance(fa, str):
            try:
                dt = datetime.fromisoformat(fa.replace("Z", "+00:00"))
                parsed_finishes.append(dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc))
            except ValueError:
                pass
    latest_finish = max(parsed_finishes, default=None)
    catalog_age_days = (
        max(0, int((datetime.now(timezone.utc) - latest_finish).total_seconds() // 86400))
        if latest_finish
        else None
    )
    commit_sha = (os.environ.get("VERCEL_GIT_COMMIT_SHA") or "").strip()[:7] or None
    return {
        "status": "ok",
        "version": __version__,
        "commit": commit_sha,
        "albums": albums_n,
        "pressings": pressings_n,
        "covers_indexed": covers_n,
        "catalog_age_days": catalog_age_days,
        "stale": catalog_age_days is not None and catalog_age_days > 35,
        "sources": sources,
    }


LLMS_TXT = """# Open Vinyl

> Free, open-source vinyl record catalog API & MCP server — 8.1M vinyl pressings grouped into 3.9M albums from Discogs (CC0) and MusicBrainz (CC0) with Cover Art Archive links.

## Endpoints & Discovery

- Base URL: https://api.openvinyl.dev
- OpenAPI 3.1 spec: https://api.openvinyl.dev/openapi.json (also https://openvinyl.dev/openapi.json)
- MCP server (Streamable HTTP, no key): https://api.openvinyl.dev/mcp
- Documentation: https://docs.openvinyl.dev
- Full docs for LLMs: https://docs.openvinyl.dev/llms-full.txt
- Source code (Apache-2.0): https://github.com/pooowell/open-vinyl

## Auth, Rate Limits, Caching & Commercial Use

- No API key required: anonymous access is 30 req/min and 5,000 req/day per IP.
- Optional API keys (`Authorization: Bearer ov_live_...`) raise limits; email hello@openvinyl.dev.
- Rate-limit headers on every response: `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, `X-RateLimit-Daily-Limit`, `X-RateLimit-Daily-Remaining` (plus `Retry-After` on 429/503).
- License & caching: catalog metadata and API outputs are CC0 1.0 (public domain). You may cache and store looked-up responses (Postgres, Redis, CDN, local storage) and use them in commercial apps without attribution. Cover Art Archive image URLs are linked only (not CC0, not re-hosted). Do not crawl the entire catalog over HTTP; self-host or ingest upstream dumps instead.

## Core REST Endpoints

- `GET /v1/albums?q=<artist title>` — search vinyl albums
- `GET /v1/albums?barcode=<upc/ean>` — barcode lookup (with 1980s WEA 11/12-digit fallback)
- `GET /v1/albums?isrc=<isrc1,isrc2>` — resolve 1–50 song ISRCs to vinyl albums
- `GET /v1/albums?spotify_id=<id1,id2>` — resolve 1–50 Spotify album IDs to vinyl albums
- `GET /v1/albums/discover?sort=popular|recent&type=album&genre=Jazz` — browse catalog
- `GET /v1/albums/match?q=...&q=barcode:...` — batch match up to 25 queries
- `POST /v1/barcodes/batch` — pressing-aware batch lookup of 1–100 barcodes
- `POST /v1/pressings/batch` — batch lookup of 1–100 Discogs release IDs (`found` / `not_found`, optional `include`: `tracklist`, `identifiers`, `manufacturing`, `derived`)
- `POST /v1/albums/batch` — batch lookup of 1–100 Open Vinyl album IDs (`m…`/`g…`/`r…`) or Discogs master IDs
- `GET /v1/albums/{id}` — album details + Spotify/MusicBrainz links (`?include=tracklist`)
- `GET /v1/albums/{id}/pressings` — filter pressings (`country`, `year`, `label`, `format`, `plant`, `catno`, `runout`, `colored`, `color`) with live facet counts
- `GET /v1/pressings/{release_id}` — full pressing record with provenance and derived fields
- `GET /v1/search?catno=...&runout=...&barcode=...` — exact code lookup
- `GET /v1/artists?q=...`, `GET /v1/artists/{id}`, `GET /v1/artists/{id}/albums` — artist search & cursor-paginated discography
- `GET /v1/labels?q=...`, `GET /v1/labels/{id}`, `GET /v1/labels/{id}/pressings` — label search & cursor-paginated catalog

## Quick Examples

```bash
# Barcode lookup
curl "https://api.openvinyl.dev/v1/albums?barcode=093624952176"

# Batch enrich Discogs release IDs (up to 100 per request)
curl -X POST "https://api.openvinyl.dev/v1/pressings/batch" \\
  -H "Content-Type: application/json" \\
  -d '{"ids":[367104,11346765],"include":["tracklist"]}'
```

```ts
// TypeScript (Node 18+ / Bun / Deno / Browser — CORS enabled)
const res = await fetch("https://api.openvinyl.dev/v1/pressings/batch", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ ids: [367104, 11346765], include: ["identifiers"] }),
});
const { found, not_found } = await res.json();
```
"""


@app.get("/llms.txt", include_in_schema=False)
def llms_txt() -> PlainTextResponse:
    return PlainTextResponse(LLMS_TXT, headers={"Cache-Control": "public, max-age=300, s-maxage=3600"})


# ---------------------------------------------------------------- Admin (hidden)
app.include_router(admin.router)

# ---------------------------------------------------------------- MCP (agents)
# Mounted last so the REST routes above take precedence. Same keys and limits as /v1 (see rate_limit).

from contextlib import asynccontextmanager  # noqa: E402

from openvinyl import mcp_server  # noqa: E402

mcp = mcp_server.build(sys.modules[__name__])
app.mount("/", mcp_server.http_app(mcp))


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    # Open the shared DB pool, run the mounted MCP session manager, and flush usage on shutdown.
    db.open_pool()
    try:
        async with mcp.session_manager.run():
            yield
    finally:
        try:
            limiter.flush()
        except Exception as e:
            print(f"shutdown usage flush failed: {e!r}", flush=True)
        db.close_pool()


app.router.lifespan_context = _lifespan
