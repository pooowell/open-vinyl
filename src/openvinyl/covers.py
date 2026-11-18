"""Cover image embeddings: embed Cover Art Archive fronts, then find covers that look like a photo.

Images are fetched into memory, embedded with CLIP, and dropped. Only the
vector is stored (cover.embedding). Needs the optional deps: `uv sync --extra embed`.

Backfill order: front covers of MusicBrainz releases that link to a Discogs
vinyl release, since those are the ones we can turn into a pressing.
"""

from __future__ import annotations

import io
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from typing import Callable

from openvinyl import db

MODEL_NAME, PRETRAINED = "ViT-B-32", "laion2b_s34b_b79k"
MODEL_ID = f"{MODEL_NAME}/{PRETRAINED}"
USER_AGENT = "open-vinyl/0.1 (open-source vinyl catalog)"
BATCH = 64

TODO_SQL = """
select distinct on (ca.release) ca.id, ca.release, mr.gid
  from cover_art_archive.cover_art ca
  join cover_art_archive.cover_art_type t on t.id = ca.id and t.type_id = 1   -- 1 = Front
  join musicbrainz.release mr on mr.id = ca.release
 where exists (select 1 from musicbrainz.discogs_xref x
                 join discogs.release r on r.id = x.discogs_id
                where x.mb_entity = 'release' and x.discogs_entity = 'release' and x.mb_id = ca.release)
   and not exists (select 1 from cover.embedding e where e.mb_release_id = ca.release)
   and not exists (select 1 from cover.fetch_failure f where f.caa_image_id = ca.id)
 order by ca.release, ca.ordering
 limit %s
"""


@lru_cache(maxsize=1)
def _model():
    import open_clip
    import torch

    device = "mps" if torch.backends.mps.is_available() else "cpu"
    model, _, preprocess = open_clip.create_model_and_transforms(MODEL_NAME, pretrained=PRETRAINED, device=device)
    model.eval()
    return model, preprocess, device


def embed_images(images: list[bytes]) -> list[list[float]]:
    """CLIP-embed raw image bytes. Returns L2-normalized 512-d vectors."""
    import torch
    from PIL import Image

    model, preprocess, device = _model()
    batch = torch.stack([preprocess(Image.open(io.BytesIO(b)).convert("RGB")) for b in images]).to(device)
    with torch.no_grad():
        vecs = model.encode_image(batch)
        vecs = vecs / vecs.norm(dim=-1, keepdim=True)
    return vecs.cpu().tolist()


def _fetch(gid: str, image_id: int, size: int = 250) -> tuple[bytes | None, int | None, str | None]:
    url = f"https://coverartarchive.org/release/{gid}/{image_id}-{size}.jpg"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read(), None, None
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and attempt < 2:
                time.sleep(5 * (attempt + 1))
                continue
            return None, e.code, str(e)
        except Exception as e:  # timeouts, resets
            if attempt < 2:
                time.sleep(5 * (attempt + 1))
                continue
            return None, None, repr(e)
    return None, None, "gave up"


def backfill(limit: int, workers: int = 4, log: Callable[[str], None] = print) -> dict:
    """Embed up to `limit` front covers that aren't embedded yet. Safe to stop and rerun."""
    done = failed = 0
    started = time.monotonic()
    with db.connect() as conn:
        todo = conn.execute(TODO_SQL, (limit,)).fetchall()
        log(f"covers: {len(todo):,} to embed with {workers} download workers")
        with ThreadPoolExecutor(workers) as pool:
            for i in range(0, len(todo), BATCH):
                chunk = todo[i:i + BATCH]
                results = list(pool.map(lambda row: _fetch(str(row[2]), row[0]), chunk))
                ok = [(row, img) for row, (img, _, _) in zip(chunk, results) if img]
                bad = [(row, status, err) for row, (img, status, err) in zip(chunk, results) if not img]
                vecs = []
                if ok:
                    try:
                        vecs = embed_images([img for _, img in ok])
                    except Exception:  # one unreadable image: fall back to one at a time
                        vecs = []
                        for row, img in ok:
                            try:
                                vecs.append(embed_images([img])[0])
                            except Exception as e:
                                vecs.append(None)
                                bad.append((row, None, f"decode: {e!r}"))
                with conn.transaction():
                    for (row, _), vec in zip(ok, vecs):
                        if vec is None:
                            continue
                        conn.execute(
                            "insert into cover.embedding (caa_image_id, mb_release_id, model, embedding) "
                            "values (%s, %s, %s, %s::vector) on conflict do nothing",
                            (row[0], row[1], MODEL_ID, str(vec)),
                        )
                        done += 1
                    for row, status, err in bad:
                        conn.execute(
                            "insert into cover.fetch_failure (caa_image_id, http_status, error) values (%s, %s, %s) "
                            "on conflict (caa_image_id) do update set http_status = excluded.http_status, "
                            "error = excluded.error, tried_at = now()",
                            (row[0], status, (err or "")[:500]),
                        )
                        failed += 1
                rate = (done + failed) / (time.monotonic() - started)
                log(f"covers: {done:,} embedded, {failed:,} failed, {rate:.1f}/s")
    return {"embedded": done, "failed": failed, "seconds": time.monotonic() - started}


def similar(image: bytes, k: int = 10) -> list[tuple]:
    """Covers closest to a photo: (discogs release id, mb release gid, title, cosine similarity)."""
    vec = embed_images([image])[0]
    with db.connect() as conn:
        return conn.execute(
            """select x.discogs_id, mr.gid, mr.name, 1 - (e.embedding <=> %s::vector) as similarity
                 from (select * from cover.embedding order by embedding <=> %s::vector limit %s) e
                 join musicbrainz.release mr on mr.id = e.mb_release_id
                 join musicbrainz.discogs_xref x on x.mb_entity = 'release' and x.discogs_entity = 'release'
                                                and x.mb_id = e.mb_release_id
                order by similarity desc""",
            (str(vec), str(vec), k),
        ).fetchall()


def similar_albums(image: bytes, k: int = 10, pool: int = 200) -> list[dict]:
    """Albums whose covers look like the photo.

    Takes the `pool` nearest cover embeddings, maps each to its album through the
    Discogs link and catalog.pressing, and keeps each album's best score. Covers
    are shared across most pressings, so a photo identifies the album, not the pressing.
    """
    vec = str(embed_images([image])[0])
    with db.connect() as conn:
        rows = conn.execute(
            """with near as (
                   select e.mb_release_id, 1 - (e.embedding <=> %(v)s::vector) as similarity
                     from cover.embedding e order by e.embedding <=> %(v)s::vector limit %(pool)s),
               -- A cover reaches an album two ways: its MB release is linked to one of the album's
               -- Discogs pressings, or it's in the album's MB release group (CD and other editions
               -- of the same album share the artwork but have no Discogs vinyl link).
               hits as (
                   select p.album_id, n.similarity, p.release_id
                     from near n
                     join musicbrainz.discogs_xref x on x.mb_entity = 'release' and x.discogs_entity = 'release'
                                                    and x.mb_id = n.mb_release_id
                     join catalog.pressing p on p.release_id = x.discogs_id
                   union all
                   select a.id, n.similarity, null
                     from near n
                     join musicbrainz.release r on r.id = n.mb_release_id
                     join musicbrainz.release_group rg on rg.id = r.release_group
                     join catalog.album a on a.mb_release_group = rg.gid)
               select album_id, max(similarity) as similarity, count(distinct release_id) as matched_pressings
                 from hits
                group by album_id
                order by similarity desc
                limit %(k)s""",
            {"v": vec, "pool": pool, "k": k},
        ).fetchall()
    return [{"album_id": a, "similarity": float(s), "matched_pressings": n} for a, s, n in rows]
