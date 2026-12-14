"""Automated catalog refresh helpers: upstream checks, verified downloads, and quality gates.

Designed so any orchestrator (GitHub Actions, Dagster, cron, or manual CLI) can run the same
5-node pipeline without embedding credentials or environment details in code:

    1. openvinyl check-upstream --github-output "$GITHUB_OUTPUT"
    2. openvinyl fetch discogs --dump YYYY-MM-01   |   openvinyl fetch musicbrainz --export ...
    3. openvinyl ingest ... / ingest-mb ... / ingest-wikidata
    4. openvinyl build-catalog
    5. openvinyl quality-gate  ->  openvinyl publish
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import time
import urllib.error
import urllib.request
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Callable

from openvinyl import db, discogs, musicbrainz

USER_AGENT = "open-vinyl/0.2 (open-source vinyl catalog; https://openvinyl.dev)"
DISCOGS_DOWNLOAD_BASE = "https://data.discogs.com/?download="
MB_FULLEXPORT_BASE = "https://data.metabrainz.org/pub/musicbrainz/data/fullexport"
MB_FILES = ("mbdump.tar.bz2", "mbdump-cover-art-archive.tar.bz2")


def _http_text(url: str, timeout: int = 30) -> str | None:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            if r.status != 200:
                return None
            return r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        if e.code in (403, 404):
            return None
        raise


def _parse_checksums(text: str) -> dict[str, str]:
    """Parse standard `<sha256> [*]<filename>` checksum manifests."""
    out: dict[str, str] = {}
    for line in text.splitlines():
        parts = line.strip().split()
        if len(parts) >= 2 and re.fullmatch(r"[0-9a-fA-F]{64}", parts[0]):
            fname = parts[1].lstrip("*")
            out[fname] = parts[0].lower()
    return out


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(1 << 20):
            h.update(chunk)
    return h.hexdigest()


def _download_verified(url: str, dest: Path, expected_sha256: str, log: Callable[[str], None] = print) -> Path:
    """Download a file to `dest` and verify its SHA256 checksum; skip if already present and valid."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists():
        log(f"fetch: checking existing {dest.name}…")
        if _sha256_file(dest) == expected_sha256:
            log(f"fetch: {dest.name} already verified (SHA256 OK); skipping download")
            return dest
        log(f"fetch: {dest.name} checksum mismatch; re-downloading")

    tmp = dest.with_suffix(dest.suffix + ".part")
    t0 = time.monotonic()
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    h = hashlib.sha256()
    written = 0
    last_log = t0
    with urllib.request.urlopen(req, timeout=600) as r, tmp.open("wb") as out:
        total = int(r.headers.get("Content-Length") or 0)
        while chunk := r.read(1 << 20):
            out.write(chunk)
            h.update(chunk)
            written += len(chunk)
            now = time.monotonic()
            if now - last_log >= 20:
                pct = f" ({written / total * 100:.1f}%)" if total else ""
                log(f"fetch: {dest.name} {written / (1 << 20):.0f} MB{pct}")
                last_log = now

    got = h.hexdigest()
    if got != expected_sha256:
        tmp.unlink(missing_ok=True)
        raise RuntimeError(f"SHA256 mismatch for {dest.name}: expected {expected_sha256}, got {got}")
    tmp.replace(dest)
    log(f"fetch: {dest.name} verified ({written / (1 << 20):.1f} MB in {time.monotonic() - t0:.1f}s)")
    return dest


# --------------------------------------------------------------------------- upstream checks

def latest_discogs_dump(today: date | None = None) -> tuple[str, dict[str, str]] | None:
    """Find the newest available monthly Discogs dump (`YYYY-MM-01`) and its SHA256 manifest."""
    ref = (today or date.today()).replace(day=1)
    candidates = [ref, (ref - timedelta(days=1)).replace(day=1)]
    for cand in candidates:
        ymd = cand.strftime("%Y%m%d")
        url = f"{DISCOGS_DOWNLOAD_BASE}data/{cand.year}/discogs_{ymd}_CHECKSUM.txt"
        text = _http_text(url)
        if not text:
            continue
        sums = _parse_checksums(text)
        if len(sums) >= 4:
            return cand.isoformat(), sums
    return None


def latest_musicbrainz_export() -> tuple[str, date]:
    """Return `(export_name, export_date)` from MetaBrainz `LATEST` (e.g. `20261210-162346`)."""
    raw = _http_text(f"{MB_FULLEXPORT_BASE}/LATEST")
    if not raw:
        raise RuntimeError("Could not fetch MusicBrainz LATEST pointer")
    name = raw.strip().splitlines()[0].strip().rstrip("/")
    if not re.fullmatch(r"\d{8}-\d{6}", name):
        raise RuntimeError(f"Unexpected MusicBrainz LATEST format: {name!r}")
    return name, date(int(name[:4]), int(name[4:6]), int(name[6:8]))


def _loaded_dates() -> dict[str, date | None]:
    """Latest succeeded dump_date per upstream source from ops.ingest_run."""
    out: dict[str, date | None] = {"discogs": None, "musicbrainz": None, "wikidata": None}
    with db.connect() as conn:
        rows = conn.execute(
            """select source, max(dump_date) from ops.ingest_run
                where status = 'succeeded' and source in ('discogs', 'musicbrainz', 'wikidata')
                group by source"""
        ).fetchall()
    for src, dt in rows:
        out[src] = dt
    return out


def check_upstream(
    *,
    wikidata_max_age_days: int = 25,
    today: date | None = None,
) -> dict[str, Any]:
    """Compare upstream dump dates against local `ops.ingest_run` in ~2 seconds."""
    ref = today or date.today()
    loaded = _loaded_dates()

    dg = latest_discogs_dump(ref)
    dg_latest = dg[0] if dg else None
    dg_loaded = loaded["discogs"].isoformat() if loaded["discogs"] else None
    dg_changed = bool(dg_latest and (not dg_loaded or dg_latest > dg_loaded))

    mb_export, mb_date = latest_musicbrainz_export()
    mb_loaded = loaded["musicbrainz"].isoformat() if loaded["musicbrainz"] else None
    mb_changed = bool(not mb_loaded or mb_date.isoformat() > mb_loaded)

    wd_loaded = loaded["wikidata"]
    wd_age = (ref - wd_loaded).days if wd_loaded else None
    wd_changed = bool(wd_age is None or wd_age >= wikidata_max_age_days or dg_changed or mb_changed)

    any_changed = dg_changed or mb_changed or wd_changed
    return {
        "any_changed": any_changed,
        "discogs_changed": dg_changed,
        "discogs_latest": dg_latest or "",
        "discogs_loaded": dg_loaded or "",
        "mb_changed": mb_changed,
        "mb_latest_export": mb_export,
        "mb_latest_date": mb_date.isoformat(),
        "mb_loaded": mb_loaded or "",
        "wikidata_changed": wd_changed,
        "wikidata_loaded": wd_loaded.isoformat() if wd_loaded else "",
        "wikidata_age_days": wd_age if wd_age is not None else -1,
    }


def write_github_outputs(status: dict[str, Any], path: str | Path) -> None:
    """Append key=value lines for GitHub Actions `$GITHUB_OUTPUT`."""
    with Path(path).open("a", encoding="utf-8") as f:
        for k, v in status.items():
            val = str(v).lower() if isinstance(v, bool) else str(v)
            f.write(f"{k}={val}\n")


# --------------------------------------------------------------------------- verified downloads

def fetch_discogs(dump_date: str | None = None, log: Callable[[str], None] = print) -> tuple[str, list[Path]]:
    """Download and SHA256-verify all 4 monthly Discogs XML dumps into `data/`."""
    if dump_date:
        d = date.fromisoformat(dump_date)
        ymd = d.strftime("%Y%m%d")
        text = _http_text(f"{DISCOGS_DOWNLOAD_BASE}data/{d.year}/discogs_{ymd}_CHECKSUM.txt")
        if not text:
            raise RuntimeError(f"Discogs checksum manifest not found for {dump_date}")
        sums = _parse_checksums(text)
    else:
        found = latest_discogs_dump()
        if not found:
            raise RuntimeError("Could not locate latest Discogs monthly dump")
        dump_date, sums = found
        d = date.fromisoformat(dump_date)
        ymd = d.strftime("%Y%m%d")

    discogs.DATA_DIR.mkdir(parents=True, exist_ok=True)
    checksum_path = discogs.DATA_DIR / f"discogs_{ymd}_CHECKSUM.txt"
    checksum_path.write_text("\n".join(f"{sha} {fn}" for fn, sha in sums.items()) + "\n", encoding="utf-8")

    files: list[Path] = []
    for fname, sha in sorted(sums.items()):
        url = f"{DISCOGS_DOWNLOAD_BASE}data/{d.year}/{fname}"
        files.append(_download_verified(url, discogs.DATA_DIR / fname, sha, log=log))
    return dump_date, files


def fetch_musicbrainz(export: str | None = None, log: Callable[[str], None] = print) -> tuple[str, list[Path]]:
    """Download and SHA256-verify MusicBrainz core + cover-art tarballs into `data/musicbrainz/<export>/`."""
    if not export:
        export, _ = latest_musicbrainz_export()
    manifest_url = f"{MB_FULLEXPORT_BASE}/{export}/SHA256SUMS"
    manifest = _http_text(manifest_url)
    if not manifest:
        raise RuntimeError(f"MusicBrainz SHA256SUMS not found at {manifest_url}")
    sums = _parse_checksums(manifest)

    out_dir = musicbrainz.DATA_DIR / export
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "SHA256SUMS").write_text(manifest, encoding="utf-8")

    files: list[Path] = []
    for fname in MB_FILES:
        if fname not in sums:
            raise RuntimeError(f"{fname} missing from MusicBrainz SHA256SUMS for {export}")
        url = f"{MB_FULLEXPORT_BASE}/{export}/{fname}"
        files.append(_download_verified(url, out_dir / fname, sums[fname], log=log))
    return export, files


# --------------------------------------------------------------------------- quality gates

def run_quality_gates(
    *,
    min_albums: int = 3_800_000,
    min_pressings: int = 8_000_000,
    min_covers: int = 600_000,
    min_isrcs: int = 100_000,
    min_holdout_precision: float = 0.94,
    log: Callable[[str], None] = print,
) -> dict[str, Any]:
    """Validate local catalog quality before publishing to production. Raises RuntimeError on failure."""
    failures: list[str] = []
    metrics: dict[str, Any] = {}

    with db.connect() as conn:
        albums_n, covers_n, mb_rg_n = conn.execute(
            "select count(*), count(cover_image_id), count(mb_release_group) from catalog.album"
        ).fetchone()
        pressings_n, mb_rel_n, bc_n = conn.execute(
            "select count(*), count(mb_release), count(*) filter (where has_barcode) from catalog.pressing"
        ).fetchone()
        isrcs_n = conn.execute("select count(*) from catalog.album_isrc").fetchone()[0]

        metrics.update(
            albums=albums_n,
            pressings=pressings_n,
            direct_covers=covers_n,
            mb_release_groups=mb_rg_n,
            mb_releases=mb_rel_n,
            pressings_with_barcode=bc_n,
            album_isrcs=isrcs_n,
        )

        if albums_n < min_albums:
            failures.append(f"albums {albums_n:,} < floor {min_albums:,}")
        if pressings_n < min_pressings:
            failures.append(f"pressings {pressings_n:,} < floor {min_pressings:,}")
        if covers_n < min_covers:
            failures.append(f"direct_covers {covers_n:,} < floor {min_covers:,}")
        if isrcs_n < min_isrcs:
            failures.append(f"album_isrcs {isrcs_n:,} < floor {min_isrcs:,}")

        # Derived rule holdout precision check (latest run per rule)
        rules = conn.execute(
            """select distinct on (rule_id) rule_id, precision, holdout_precision
                 from derived.rule_run order by rule_id, run_id desc"""
        ).fetchall()
        rule_metrics: dict[str, dict[str, float | None]] = {}
        for rid, prec, holdout in rules:
            p_val = float(prec) if prec is not None else None
            h_val = float(holdout) if holdout is not None else None
            rule_metrics[rid] = {"precision": p_val, "holdout_precision": h_val}
            if h_val is not None and h_val < min_holdout_precision:
                failures.append(f"derived rule {rid} holdout precision {h_val:.3f} < {min_holdout_precision:.2f}")
            elif p_val is not None and p_val < min_holdout_precision:
                failures.append(f"derived rule {rid} precision {p_val:.3f} < {min_holdout_precision:.2f}")
        metrics["derived_rules"] = rule_metrics

        # Golden catalog lookups (real-world smoke assertions)
        rumours = conn.execute(
            "select id, cover_image_id from catalog.album where id = 'm38722'"
        ).fetchone()
        if not rumours or not rumours[1]:
            failures.append("golden check failed: Fleetwood Mac - Rumours (m38722) missing cover")

        # Verify at least one known ISRC resolves to a vinyl album
        sample_isrc = conn.execute(
            "select isrc, album_id, track_title from catalog.album_isrc where album_id = 'm38722' limit 1"
        ).fetchone()
        if not sample_isrc:
            failures.append("golden check failed: no ISRC mapped for Fleetwood Mac - Rumours (m38722)")
        else:
            metrics["golden_isrc_sample"] = {
                "isrc": sample_isrc[0],
                "album_id": sample_isrc[1],
                "track_title": sample_isrc[2],
            }

    log("quality-gate: " + json.dumps(metrics, default=str))
    if failures:
        for msg in failures:
            log(f"quality-gate FAIL: {msg}")
        raise RuntimeError(f"Quality gates failed ({len(failures)}): " + "; ".join(failures))
    log("quality-gate: ALL CHECKS PASSED")
    return metrics
