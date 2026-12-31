"""Unit tests for P0 API validation, run-size parsing, rate-limiter bounds, and publish helpers."""

from __future__ import annotations

import os
import threading
import time

from fastapi.testclient import TestClient

from openvinyl import api, keys, mcp_server, publish
from openvinyl.keys import Caller, RateLimiter


def test_parse_run_size_avoids_years_and_weights():
    # False positives that previously matched as copy counts:
    assert api._parse_run_size("1st pressing 1978, Gatefold sleeve") is None
    assert api._parse_run_size("Pressed in 1982 on 180g heavyweight vinyl") is None
    assert api._parse_run_size("Limited 180g pressing, 33 rpm") is None
    assert api._parse_run_size("Edition of 1979") is None

    # True positives that should match:
    r1 = api._parse_run_size("Limited edition of 500 on blue vinyl")
    assert r1 is not None and r1["copies"] == 500

    r2 = api._parse_run_size("Hand-numbered 1,000 copies")
    assert r2 is not None and r2["copies"] == 1000

    r3 = api._parse_run_size("300 pressed for Record Store Day")
    assert r3 is not None and r3["copies"] == 300

    r4 = api._parse_run_size("Limited to 2000 copies worldwide")
    assert r4 is not None and r4["copies"] == 2000


def test_query_param_bounds_and_validation():
    client = TestClient(api.app, raise_server_exceptions=False)

    # Whitespace-only q must fail with 422 instead of scanning Postgres
    assert client.get("/v1/albums?q=%20%20%20").status_code == 422

    # Non-positive limit / negative offset must fail with 422 (never 500)
    assert client.get("/v1/albums?q=radiohead&limit=0").status_code == 422
    assert client.get("/v1/albums?q=radiohead&limit=-5").status_code == 422
    assert client.get("/v1/albums/m10362/pressings?offset=-1").status_code == 422
    assert client.get("/v1/albums/m10362/pressings?limit=0").status_code == 422
    assert client.get("/v1/search?catno=ABC123&limit=0").status_code == 422

    # Short runout alone must return 422 with explanation
    r = client.get("/v1/search?runout=SST")
    assert r.status_code == 422
    assert "4" in r.json()["detail"]


def test_review_queue_requires_admin_token(monkeypatch):
    client = TestClient(api.app, raise_server_exceptions=False)
    monkeypatch.delenv("OPENVINYL_ADMIN_TOKEN", raising=False)
    assert client.get("/v1/contributions").status_code == 403

    monkeypatch.setenv("OPENVINYL_ADMIN_TOKEN", "secret-review-token")
    assert client.get("/v1/contributions").status_code == 403
    assert client.get("/v1/contributions", headers={"X-Admin-Token": "wrong"}).status_code == 403


def test_contribution_evidence_size_limit():
    client = TestClient(api.app, raise_server_exceptions=False)
    big = {"notes": "x" * (api.MAX_EVIDENCE_BYTES + 100)}
    r = client.post(
        "/v1/contributions",
        json={
            "target_kind": "pressing",
            "release_id": 123,
            "field": "notes",
            "value": "test",
            "submitter": "test-user",
            "evidence": big,
        },
    )
    assert r.status_code == 422
    assert "KB" in r.json()["detail"]


def test_cors_allows_post_for_browser_clients():
    client = TestClient(api.app)
    r = client.options(
        "/v1/contributions",
        headers={
            "Origin": "https://example.com",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type, Authorization",
        },
    )
    assert r.status_code == 200
    assert "POST" in r.headers.get("access-control-allow-methods", "")


def test_rate_limiter_prunes_stale_buckets_and_invalid_keys(monkeypatch):
    monkeypatch.setattr(keys, "MAX_BUCKETS", 10)
    monkeypatch.setattr(keys, "MAX_INVALID_KEY_CACHE", 5)
    lim = RateLimiter(require_keys=False)
    lim._ensure_flusher = lambda: None
    t = [1000.0]
    monkeypatch.setattr(keys.time, "monotonic", lambda: t[0])

    # Flood 25 distinct IPs; buckets must stay bounded at MAX_BUCKETS
    for i in range(25):
        t[0] += 1.0
        assert lim.check(None, f"198.51.100.{i}").allowed
    assert len(lim._buckets) <= 10

    # Flood invalid key cache entries; negative cache stays bounded
    lim._last_prune = 0.0
    for i in range(15):
        lim._keys[f"bad-{i}"] = (t[0] + i, None)
    lim._prune_keys_locked(t[0] + 15)
    assert sum(1 for _, c in lim._keys.values() if c is None) <= 5


def test_rate_limiter_does_not_hold_lock_during_today_count(monkeypatch):
    """Ensure slow DB seeding in _today_count does not stall other callers."""
    lim = RateLimiter(require_keys=True)
    caller1 = Caller("key", "k1", 1, "free", per_minute=60, per_day=100)
    caller2 = Caller("key", "k2", 2, "free", per_minute=60, per_day=100)
    monkeypatch.setattr(lim, "_lookup", lambda k: caller1 if k == "ov_live_one" else caller2)
    monkeypatch.setattr(lim, "_ensure_flusher", lambda: None)

    entered = threading.Event()
    release = threading.Event()

    def slow_today_count(caller: Caller, day: str) -> int:
        if caller.key_id == 1:
            entered.set()
            release.wait(timeout=2.0)
        return 0

    monkeypatch.setattr(lim, "_today_count", slow_today_count)

    res1 = []
    t1 = threading.Thread(target=lambda: res1.append(lim.check("ov_live_one", "1.1.1.1")))
    t1.start()
    assert entered.wait(timeout=1.0)

    # While caller1 is blocked in _today_count, caller2 must still complete immediately
    t0 = time.monotonic()
    d2 = lim.check("ov_live_two", "2.2.2.2")
    elapsed = time.monotonic() - t0
    release.set()
    t1.join(timeout=2.0)

    assert d2.allowed and elapsed < 0.5
    assert res1 and res1[0].allowed


def test_publish_create_index_if_not_exists():
    ddl = "CREATE INDEX album_search_trgm ON catalog.album USING gin (search_text gin_trgm_ops)"
    out = publish._create_index_if_not_exists(ddl)
    assert out.startswith("CREATE INDEX IF NOT EXISTS album_search_trgm")
    assert publish._create_index_if_not_exists(out) == out


def test_mcp_allowed_hosts_configurable(monkeypatch):
    monkeypatch.setenv("MCP_ALLOWED_HOSTS", "qa-api.openvinyl.dev, localhost:*")
    assert mcp_server._env_list("MCP_ALLOWED_HOSTS", ["default"]) == ["qa-api.openvinyl.dev", "localhost:*"]
    monkeypatch.delenv("MCP_ALLOWED_HOSTS", raising=False)
    assert mcp_server._env_list("MCP_ALLOWED_HOSTS", ["default"]) == ["default"]


def test_client_ip_prefers_vercel_forwarded_for():
    class _FakeReq:
        def __init__(self, headers):
            self.headers = headers
            self.client = None

    req = _FakeReq({
        "x-vercel-forwarded-for": "203.0.113.42",
        "x-real-ip": "198.51.100.1",
        "x-forwarded-for": "1.2.3.4, 5.6.7.8",
    })
    assert api.client_ip(req) == "203.0.113.42"

    req_fallback = _FakeReq({"x-real-ip": "198.51.100.1", "x-forwarded-for": "1.2.3.4"})
    assert api.client_ip(req_fallback) == "198.51.100.1"


def test_db_connect_kwargs_disables_prepare_for_neon_pooler(monkeypatch):
    from openvinyl import db as ov_db

    monkeypatch.delenv("OPENVINYL_DISABLE_PREPARE", raising=False)
    assert ov_db._connect_kwargs("postgresql://user:pw@ep-cool-123-pooler.us-east-1.aws.neon.tech/neondb") == {
        "prepare_threshold": None
    }
    assert ov_db._connect_kwargs("postgresql://user:pw@ep-cool-123.us-east-1.aws.neon.tech/neondb") == {}

    monkeypatch.setenv("DATABASE_URL", "postgresql://pooled")
    monkeypatch.setenv("DATABASE_URL_UNPOOLED", "postgresql://direct")
    assert ov_db.direct_database_url() == "postgresql://direct"


def test_upstash_rate_limiter_enforces_limits_and_falls_back(monkeypatch):
    class _FakeUpstash:
        def __init__(self, responses):
            self._responses = list(responses)

        def increment(self, caller_id: str, minute_bucket: int, day: str) -> tuple[int, int]:
            nxt = self._responses.pop(0)
            if isinstance(nxt, Exception):
                raise nxt
            return nxt

    fake = _FakeUpstash([(1, 1), (31, 31), (5, 5001), RuntimeError("network timeout")])
    lim = RateLimiter(require_keys=False, upstash=fake)
    lim._ensure_flusher = lambda: None

    ok = lim.check(None, "203.0.113.9")
    assert ok.allowed and ok.headers["X-RateLimit-Remaining"] == "29"
    assert ok.headers["X-RateLimit-Daily-Remaining"] == "4999"

    per_min = lim.check(None, "203.0.113.9")
    assert not per_min.allowed and per_min.status == 429 and "per minute" in (per_min.error or "")

    per_day = lim.check(None, "203.0.113.9")
    assert not per_day.allowed and per_day.status == 429 and "Daily limit" in (per_day.error or "")

    # On Upstash network failure, falls back cleanly to in-memory limiter (fail-open)
    fallback = lim.check(None, "203.0.113.9")
    assert fallback.allowed


def test_cache_control_headers_for_catalog_health_and_private_routes():
    class _FakeResp:
        def __init__(self, status_code=200):
            self.status_code = status_code
            self.headers = {}

    class _FakeReq:
        def __init__(self, path, method="GET"):
            self.method = method
            self.url = type("U", (), {"path": path})()

    r_anon = _FakeResp(200)
    api._apply_cache_headers(_FakeReq("/v1/albums"), r_anon, authenticated=False)
    assert "public" in r_anon.headers["Cache-Control"] and "s-maxage=3600" in r_anon.headers["Cache-Control"]

    r_auth = _FakeResp(200)
    api._apply_cache_headers(_FakeReq("/v1/albums/m10362"), r_auth, authenticated=True)
    assert r_auth.headers["Cache-Control"] == "private, max-age=60"

    r_health = _FakeResp(200)
    api._apply_cache_headers(_FakeReq("/v1/health"), r_health, authenticated=False)
    assert r_health.headers["Cache-Control"] == "no-store"

    r_me = _FakeResp(200)
    api._apply_cache_headers(_FakeReq("/v1/me"), r_me, authenticated=True)
    assert r_me.headers["Cache-Control"] == "private, no-store"


def test_vercel_entrypoint_and_kv_rest_env_vars(monkeypatch):
    import app as vercel_entry

    assert vercel_entry.app is api.app

    monkeypatch.delenv("UPSTASH_REDIS_REST_URL", raising=False)
    monkeypatch.delenv("UPSTASH_REDIS_REST_TOKEN", raising=False)
    monkeypatch.setenv("KV_REST_API_URL", "https://example.upstash.io")
    monkeypatch.setenv("KV_REST_API_TOKEN", "test-token")
    lim = RateLimiter(require_keys=False)
    client = lim._get_upstash()
    assert client is not None and client.url == "https://example.upstash.io" and client.token == "test-token"


def test_clean_artist_and_caa_release_group_cover_fallback():
    assert api._clean_artist("Sombr (2)") == "Sombr"
    assert api._clean_artist("Phoenix (14)") == "Phoenix"
    assert api._clean_artist("Sombr (2), Phoenix (14)") == "Sombr, Phoenix"
    assert api._clean_artist("Studio (2) & Friends") == "Studio & Friends"
    assert api._clean_artist("Band (1977)") == "Band (1977)"
    assert api._clean_artist("Blink-182") == "Blink-182"
    assert api._clean_artist("21 Savage") == "21 Savage"
    assert api._clean_artist(None) is None

    card = api._album_card({
        "id": "m861083",
        "artist": "Tame Impala (2)",
        "title": "Currents",
        "year": 2015,
        "vinyl_versions": 120,
        "cover_mb_release": None,
        "cover_image_id": None,
        "mb_release_group": "08aa7a6c-3e43-4459-87b2-e47faf3a088a",
        "genres": ["Electronic"],
    })
    assert card["artist"] == "Tame Impala"
    assert card["cover"] == "https://coverartarchive.org/release-group/08aa7a6c-3e43-4459-87b2-e47faf3a088a/front-500"
    assert card["cover_lg"] == "https://coverartarchive.org/release-group/08aa7a6c-3e43-4459-87b2-e47faf3a088a/front-1200"

    direct_card = api._album_card({
        "id": "m38722",
        "artist": "Fleetwood Mac",
        "title": "Rumours",
        "year": 1977,
        "vinyl_versions": 503,
        "cover_mb_release": "11111111-2222-3333-4444-555555555555",
        "cover_image_id": 987654321,
        "mb_release_group": None,
        "genres": ["Rock"],
    })
    assert direct_card["cover"] == "https://coverartarchive.org/release/11111111-2222-3333-4444-555555555555/987654321-500.jpg"
    assert direct_card["cover_lg"] == "https://coverartarchive.org/release/11111111-2222-3333-4444-555555555555/987654321-1200.jpg"


def test_wea_11_and_12_digit_barcode_fallback():
    # Valid 12-digit UPC-A (075992368612) -> falls back to 11-digit checkless WEA body (7599236861 / 07599236861)
    assert api._upc_a_check_digit("07599236861") == "2"
    fb_from_12 = api.barcode_wea_fallback_variants("075992368612")
    assert "07599236861" in fb_from_12
    assert "7599236861" in fb_from_12

    # Valid 13-digit EAN-13 wrapping UPC-A (0075992368612) -> same 11-digit fallback
    fb_from_13 = api.barcode_wea_fallback_variants("0075992368612")
    assert "07599236861" in fb_from_13

    # 11-digit WEA input (07599236861) -> computes check digit '2' -> matches 12/13-digit forms
    fb_from_11 = api.barcode_wea_fallback_variants("07599236861")
    assert "075992368612" in fb_from_11
    assert "0075992368612" in fb_from_11

    # Invalid 12-digit check digit should NOT trigger fallback
    assert api.barcode_wea_fallback_variants("075992368619") == []


def test_batch_match_endpoint_validation_and_cache_headers():
    client = TestClient(api.app, raise_server_exceptions=False)
    # Missing q -> 422
    assert client.get("/v1/albums/match").status_code == 422
    # Too short text query -> 422
    assert client.get("/v1/albums/match?q=a").status_code == 422
    # Invalid barcode length -> 422
    assert client.get("/v1/albums/match?q=barcode:12345").status_code == 422
    # Over 25 queries -> 422
    qs = "&".join(f"q=album+{i}" for i in range(26))
    assert client.get(f"/v1/albums/match?{qs}").status_code == 422

    # Cache header applies to /v1/albums/match just like /v1/albums
    class _FakeResp:
        def __init__(self):
            self.status_code = 200
            self.headers = {}

    class _FakeReq:
        method = "GET"
        url = type("U", (), {"path": "/v1/albums/match"})()

    resp = _FakeResp()
    api._apply_cache_headers(_FakeReq(), resp, authenticated=False)
    assert "public" in resp.headers["Cache-Control"] and "s-maxage=3600" in resp.headers["Cache-Control"]


def test_db_operational_error_returns_503_with_retry_after(monkeypatch):
    import psycopg

    def _boom():
        raise psycopg.OperationalError("connection timed out")

    monkeypatch.setattr(api, "_conn", _boom)
    client = TestClient(api.app, raise_server_exceptions=False)
    r = client.get("/v1/health")
    assert r.status_code == 503
    assert r.headers.get("retry-after") == "2"
    assert "temporarily unavailable" in r.json()["detail"].lower()


def test_health_uses_exact_ingest_run_counts_without_full_table_scan(monkeypatch):
    queries: list[str] = []

    class _FakeCur:
        def __init__(self, rows):
            self._rows = rows

        def fetchall(self):
            return self._rows

        def fetchone(self):
            return self._rows[0] if self._rows else None

    class _FakeConn:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def execute(self, sql, params=None):
            queries.append(sql)
            if "ops.ingest_run" in sql:
                return _FakeCur([{
                    "source": "catalog",
                    "entity": "album+pressing",
                    "dump_date": "2026-12-14",
                    "status": "succeeded",
                    "finished_at": "2026-12-14T18:16:00Z",
                    "records_seen": 8121525,
                    "records_kept": 3938197,
                }])
            if "pg_class" in sql:
                return _FakeCur([{"n": 0}])
            if "cover.embedding" in sql:
                return _FakeCur([{"n": 0}])
            raise AssertionError(f"unexpected full scan query: {sql}")

    monkeypatch.setattr(api, "_conn", lambda: _FakeConn())
    client = TestClient(api.app)
    r = client.get("/v1/health")
    assert r.status_code == 200
    body = r.json()
    assert body["albums"] == 3938197
    assert body["pressings"] == 8121525
    assert not any("from catalog.album" in q or "from catalog.pressing" in q for q in queries)


def test_isrc_parsing_and_validation():
    assert api._parse_isrcs("us-um7-15-02498, USUM71502498, usug11904206") == ["USUM71502498", "USUG11904206"]

    client = TestClient(api.app, raise_server_exceptions=False)
    assert client.get("/v1/albums?isrc=NOT_AN_ISRC").status_code == 422
    too_many = ",".join(f"USUM715{i:05d}" for i in range(51))
    assert client.get(f"/v1/albums?isrc={too_many}").status_code == 422


def test_pipeline_checksum_parser_and_github_output(tmp_path):
    from openvinyl import pipeline

    sha1 = "a" * 64
    sha2 = "b" * 64
    parsed = pipeline._parse_checksums(f"{sha1} *mbdump.tar.bz2\n{sha2} discogs_20261201_releases.xml.gz\nignored line\n")
    assert parsed == {"mbdump.tar.bz2": sha1, "discogs_20261201_releases.xml.gz": sha2}

    out_file = tmp_path / "github_output.txt"
    pipeline.write_github_outputs({"any_changed": True, "mb_latest_export": "20261210-162346"}, out_file)
    text = out_file.read_text()
    assert "any_changed=true\n" in text
    assert "mb_latest_export=20261210-162346\n" in text


def test_blue_green_stage_index_ddl_and_wikidata_p2206_trim():
    # Standard secondary GIN index rewrite
    idx_name, ddl = publish._stage_index_ddl(
        "CREATE INDEX album_search_trgm ON catalog.album USING gin (search_text gin_trgm_ops)",
        "album_search_trgm",
        "catalog",
        "album",
        "album__next",
        "a1b2c3",
    )
    assert idx_name == "album_search_trgm_bga1b2c3"
    assert ddl == 'CREATE INDEX IF NOT EXISTS "album_search_trgm_bga1b2c3" ON "catalog"."album__next" USING gin (search_text gin_trgm_ops)'

    # Repeated blue/green swaps strip the previous _bg<hex> suffix and never exceed 63 bytes
    long_name = "a" * 58 + "_bga1b2c3"
    next_name = publish._stage_index_name(long_name, "d4e5f6")
    assert len(next_name) <= 63
    assert next_name.endswith("_bgd4e5f6")
    assert "_bga1b2c3" not in next_name

    # Wikidata publish filter keeps only P2206 (~39k rows instead of 2.92M)
    wd_claim = next(t for t in publish.TABLES if t[0] == "wikidata.claim")
    assert wd_claim[2] == "property = 'P2206'"
    assert any(t[0] == "catalog.album_isrc" for t in publish.TABLES)
    assert any(t[0] == "catalog.album_spotify_id" for t in publish.TABLES)


def test_spotify_id_parsing_validation_and_lookup(monkeypatch):
    monkeypatch.setattr(api, "limiter", RateLimiter(require_keys=False))
    parsed = api._parse_spotify_ids(
        "4LH4d3cOWNNsVw41Gqt2kv, https://open.spotify.com/album/4LH4d3cOWNNsVw41Gqt2kv?si=abc, spotify:album:1bt6q2SruMsBtcerNVtpZB"
    )
    assert parsed == ["4LH4d3cOWNNsVw41Gqt2kv", "1bt6q2SruMsBtcerNVtpZB"]

    client = TestClient(api.app, raise_server_exceptions=False)
    assert client.get("/v1/albums?spotify_id=not_valid").status_code == 422
    too_many = ",".join(f"4LH4d3cOWNNsVw41Gqt{i:03d}" for i in range(51))
    assert client.get(f"/v1/albums?spotify_id={too_many}").status_code == 422

    class _FakeCur:
        def __init__(self, rows):
            self._rows = rows

        def fetchall(self):
            return self._rows

    class _FakeConn:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def execute(self, sql, params=None):
            assert "catalog.album_spotify_id" in sql
            return _FakeCur([{
                "spotify_id": "4LH4d3cOWNNsVw41Gqt2kv",
                "source": "release_group_url",
                "id": "m10362",
                "kind": "discogs_master",
                "title": "The Dark Side Of The Moon",
                "artist": "Pink Floyd",
                "year": 1973,
                "vinyl_versions": 1200,
                "genres": ["Rock"],
                "styles": ["Psychedelic Rock"],
                "wikidata_genres": [],
                "discogs_master_id": 10362,
                "main_release_id": 1873013,
                "mb_release_group": "f5093c06-23e3-404f-aeaa-40f72885ee3a",
                "mb_release_group_source": "musicbrainz",
                "wikidata_qid": None,
                "enwiki_url": None,
                "cover_mb_release": None,
                "cover_image_id": None,
            }])

    monkeypatch.setattr(api, "_conn", lambda: _FakeConn())
    r = client.get("/v1/albums?spotify_id=4LH4d3cOWNNsVw41Gqt2kv,1bt6q2SruMsBtcerNVtpZB")
    assert r.status_code == 200
    body = r.json()
    assert body["count"] == 1
    assert body["results"][0]["albums"][0]["id"] == "m10362"
    assert body["results"][0]["albums"][0]["link_source"] == "release_group_url"
    assert body["results"][1]["albums"] == []


def test_discover_albums_validation_and_query(monkeypatch):
    monkeypatch.setattr(api, "limiter", RateLimiter(require_keys=False))
    client = TestClient(api.app, raise_server_exceptions=False)
    assert client.get("/v1/albums/discover?year_min=2025&year_max=2020").status_code == 422
    assert client.get("/v1/albums/discover?sort=bogus").status_code == 422
    assert client.get("/v1/albums/discover?limit=101").status_code == 422

    captured: list[tuple[str, dict]] = []

    class _FakeCur:
        def fetchall(self):
            return [{
                "id": "m38722",
                "kind": "discogs_master",
                "title": "Rumours",
                "artist": "Fleetwood Mac",
                "year": 1977,
                "vinyl_versions": 503,
                "genres": ["Rock"],
                "styles": ["Classic Rock", "Soft Rock"],
                "wikidata_genres": [],
                "discogs_master_id": 38722,
                "main_release_id": 100,
                "mb_release_group": None,
                "mb_release_group_source": None,
                "wikidata_qid": None,
                "enwiki_url": None,
                "cover_mb_release": "11111111-2222-3333-4444-555555555555",
                "cover_image_id": 999,
            }]

    class _FakeConn:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def execute(self, sql, params=None):
            captured.append((sql, params or {}))
            return _FakeCur()

    monkeypatch.setattr(api, "_conn", lambda: _FakeConn())
    r = client.get("/v1/albums/discover?sort=recent&genre=Rock,Jazz&year_min=1970&limit=10")
    assert r.status_code == 200
    body = r.json()
    assert body["sort"] == "recent"
    assert body["count"] == 1
    assert body["albums"][0]["id"] == "m38722"
    assert body["albums"][0]["styles"] == ["Classic Rock", "Soft Rock"]
    assert "a.genres && %(genres)s::text[]" in captured[0][0]
    assert "order by a.year desc, a.vinyl_versions desc" in captured[0][0]
    assert captured[0][1]["genres"] == ["Rock", "Jazz"]
    assert "s-maxage=3600" in r.headers.get("cache-control", "")


def test_batch_barcodes_set_based_lookup_and_wea_fallback(monkeypatch):
    monkeypatch.setattr(api, "limiter", RateLimiter(require_keys=False))
    client = TestClient(api.app, raise_server_exceptions=False)
    assert client.post("/v1/barcodes/batch", json={"barcodes": []}).status_code == 422
    assert client.post("/v1/barcodes/batch", json={"barcodes": ["12345"]}).status_code == 422
    assert client.post("/v1/barcodes/batch", json={"barcodes": ["093624952176"] * 101}).status_code == 422

    # Direct match for 093624952176 (one_pressing) + WEA 11-digit fallback for 075992368612 + miss for 999999999999
    def _fake_pressing(norm: str, release_id: int, album_id: str, title: str):
        return {
            "matched_norm": norm,
            "release_id": release_id,
            "album_id": album_id,
            "album_link": "discogs_master",
            "album_confidence": 1.0,
            "artist": "Artist",
            "title": title,
            "country": "US",
            "year": 1984,
            "released": "1984",
            "labels": ["Warner"],
            "catnos": ["W-1"],
            "descriptions": ["LP"],
            "format_text": None,
            "plants": [],
            "has_barcode": True,
            "runout_count": 0,
            "barcode_source": ["discogs"],
        }

    def _fake_album(album_id: str, title: str):
        return {
            "id": album_id,
            "kind": "discogs_master",
            "title": title,
            "artist": "Artist",
            "year": 1984,
            "vinyl_versions": 12,
            "genres": ["Rock"],
            "styles": [],
            "wikidata_genres": [],
            "discogs_master_id": 1,
            "main_release_id": 10,
            "mb_release_group": None,
            "mb_release_group_source": None,
            "wikidata_qid": None,
            "enwiki_url": None,
            "cover_mb_release": None,
            "cover_image_id": None,
        }

    calls = [0]

    class _FakeCur:
        def __init__(self, rows):
            self._rows = rows

        def fetchall(self):
            return self._rows

    class _FakeConn:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def execute(self, sql, params=None):
            if "catalog.album a where a.id = any" in sql:
                return _FakeCur([_fake_album("m1", "Direct LP"), _fake_album("m2", "WEA LP")])
            calls[0] += 1
            if calls[0] == 1:
                return _FakeCur([_fake_pressing("093624952176", 101, "m1", "Direct LP")])
            return _FakeCur([_fake_pressing("07599236861", 202, "m2", "WEA LP")])

    monkeypatch.setattr(api, "_conn", lambda: _FakeConn())
    r = client.post(
        "/v1/barcodes/batch",
        json={"barcodes": ["093624952176", "075992368612", "999999999999"], "include_pressings": True},
    )
    assert r.status_code == 200
    body = r.json()
    assert body["count"] == 3 and body["matched"] == 2
    assert body["results"][0]["match"] == "one_pressing"
    assert body["results"][0]["albums"][0]["pressings"]["matched"] == 1
    assert body["results"][1]["match"] == "one_pressing"
    assert body["results"][1]["barcode_fallback"] == "upc_check_digit"
    assert body["results"][2]["match"] == "none"


def test_album_include_tracklist_and_pressings_runout_filter(monkeypatch):
    monkeypatch.setattr(api, "limiter", RateLimiter(require_keys=False))
    client = TestClient(api.app, raise_server_exceptions=False)
    # Short runout (<2 chars) on album pressings returns 422
    assert client.get("/v1/albums/m10362/pressings?runout=A").status_code == 422

    seen_sql: list[str] = []

    class _FakeCur:
        def __init__(self, rows):
            self._rows = rows

        def fetchone(self):
            return self._rows[0] if self._rows else None

        def fetchall(self):
            return self._rows

    class _FakeConn:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def execute(self, sql, params=None):
            seen_sql.append(sql)
            if "from catalog.album a where a.id" in sql:
                return _FakeCur([{
                    "id": "m10362",
                    "kind": "discogs_master",
                    "title": "The Dark Side Of The Moon",
                    "artist": "Pink Floyd",
                    "year": 1973,
                    "vinyl_versions": 1200,
                    "genres": ["Rock"],
                    "styles": ["Psychedelic Rock"],
                    "wikidata_genres": [],
                    "discogs_master_id": 10362,
                    "main_release_id": 1873013,
                    "mb_release_group": None,
                    "mb_release_group_source": None,
                    "wikidata_qid": None,
                    "enwiki_url": None,
                    "cover_mb_release": None,
                    "cover_image_id": None,
                }])
            if "select 1 from catalog.pressing where release_id" in sql:
                return _FakeCur([{"?column?": 1}])
            if "group by 1 order by 2 desc" in sql:
                return _FakeCur([{"album_link": "discogs_master", "n": 1200, "confidence": 1.0, "reason": None}])
            if "from discogs.release_track" in sql:
                return _FakeCur([
                    {"side_pos": "A1", "title": "Speak To Me", "duration": "1:30"},
                    {"side_pos": "A2", "title": "Breathe", "duration": "2:43"},
                ])
            if "select 1 from catalog.album where id" in sql:
                return _FakeCur([{"?column?": 1}])
            if "select count(*) as n from catalog.pressing" in sql:
                return _FakeCur([{"n": 1}])
            if "group by v order by n desc" in sql:
                return _FakeCur([])
            if "from catalog.pressing p where" in sql:
                return _FakeCur([])
            return _FakeCur([])

    monkeypatch.setattr(api, "_conn", lambda: _FakeConn())
    r_alb = client.get("/v1/albums/m10362?include=tracklist")
    assert r_alb.status_code == 200
    alb = r_alb.json()
    assert alb["tracklist_release_id"] == 1873013
    assert [t["title"] for t in alb["tracklist"]] == ["Speak To Me", "Breathe"]

    r_pr = client.get("/v1/albums/m10362/pressings?runout=STERLING&country=US")
    assert r_pr.status_code == 200
    assert r_pr.json()["filters"]["runout"] == "STERLING"
    assert any("ri.type = 'Matrix / Runout'" in s and "ri.release_id = p.release_id" in s for s in seen_sql)


def test_mcp_tools_declare_read_only_annotations():
    import asyncio

    server = mcp_server.build(api)
    tools = asyncio.run(server.list_tools())
    assert len(tools) == 19
    for tool in tools:
        assert tool.title, f"Tool {tool.name} is missing a human-readable title"
        assert tool.annotations is not None, f"Tool {tool.name} is missing ToolAnnotations"
        assert tool.annotations.read_only_hint is True
        assert tool.annotations.destructive_hint is False
        assert tool.annotations.idempotent_hint is True
        assert tool.annotations.open_world_hint is False
        assert tool.annotations.model_dump(by_alias=True, exclude_none=True) == {
            "readOnlyHint": True,
            "destructiveHint": False,
            "idempotentHint": True,
            "openWorldHint": False,
        }


def test_mcp_tool_parameters_have_descriptions_and_bounds():
    import asyncio

    server = mcp_server.build(api)
    tools = asyncio.run(server.list_tools())
    by_name = {t.name: t for t in tools}

    total_params = 0
    for tool in tools:
        assert tool.description and tool.description.strip(), f"Tool {tool.name} is missing a description"
        props = tool.input_schema.get("properties", {})
        for pname, pschema in props.items():
            total_params += 1
            desc = pschema.get("description")
            assert desc and desc.strip(), f"Tool {tool.name}.{pname} is missing a schema description"
            if pname == "limit":
                assert pschema.get("minimum") == 1, f"{tool.name}.limit missing minimum=1"
                assert pschema.get("maximum") in (50, 100), f"{tool.name}.limit missing maximum"
            elif pname == "offset":
                assert pschema.get("minimum") == 0, f"{tool.name}.offset missing minimum=0"
            elif pname == "per_query":
                assert pschema.get("minimum") == 1 and pschema.get("maximum") == 5

    assert total_params == 68
    assert "fragment" in by_name["find_pressings_by_code"].input_schema["properties"]["runout"]["description"].lower()
    assert by_name["discover_albums"].input_schema["properties"]["sort"]["enum"] == ["popular", "recent"]
    assert by_name["list_artist_albums"].input_schema["properties"]["sort"]["enum"] == ["popular", "year_desc", "year_asc"]
    assert by_name["list_label_pressings"].input_schema["properties"]["sort"]["enum"] == ["year_asc", "year_desc", "id"]
    for tool_name, param, max_items in [
        ("lookup_isrc", "isrcs", 50),
        ("lookup_spotify_albums", "spotify_ids", 50),
        ("batch_match_albums", "queries", 25),
        ("batch_lookup_barcodes", "barcodes", 100),
        ("batch_get_albums", "album_ids", 100),
        ("batch_get_pressings", "release_ids", 100),
    ]:
        pschema = by_name[tool_name].input_schema["properties"][param]
        assert pschema.get("minItems") == 1 and pschema.get("maxItems") == max_items


def test_batch_pressings_validation_partial_results_and_includes(monkeypatch):
    monkeypatch.setattr(api, "limiter", RateLimiter(require_keys=False))
    client = TestClient(api.app, raise_server_exceptions=False)

    assert client.post("/v1/pressings/batch", json={"ids": []}).status_code == 422
    assert client.post("/v1/pressings/batch", json={"ids": [0]}).status_code == 422
    assert client.post("/v1/pressings/batch", json={"ids": [-5]}).status_code == 422
    assert client.post("/v1/pressings/batch", json={"ids": list(range(1, 102))}).status_code == 422
    assert client.post("/v1/pressings/batch", json={"ids": [367104], "include": ["bogus"]}).status_code == 422

    executed_sql: list[str] = []

    class _FakeCur:
        def __init__(self, rows):
            self._rows = rows

        def fetchall(self):
            return self._rows

    class _FakeConn:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def execute(self, sql, params=None):
            executed_sql.append(sql)
            if "from catalog.pressing where release_id = any" in sql:
                return _FakeCur([{
                    "release_id": 367104,
                    "album_id": "m10362",
                    "album_link": "discogs_master",
                    "album_confidence": 1.0,
                    "artist": "Pink Floyd",
                    "title": "The Dark Side Of The Moon",
                    "country": "UK",
                    "year": 1973,
                    "released": "1973-03-24",
                    "labels": ["Harvest"],
                    "label_ids": [2564],
                    "catnos": ["SHVL 804"],
                    "descriptions": ["LP", "Album", "Limited Edition"],
                    "format_text": "Blue Translucent, 180g",
                    "plants": ["EMI Records"],
                    "has_barcode": True,
                    "runout_count": 2,
                    "mb_release": "11111111-2222-3333-4444-555555555555",
                }])
            if "from catalog.album a where a.id = any" in sql:
                return _FakeCur([{
                    "id": "m10362",
                    "kind": "discogs_master",
                    "release_type": "album",
                    "title": "The Dark Side Of The Moon",
                    "artist": "Pink Floyd",
                    "artist_ids": [45467],
                    "year": 1973,
                    "vinyl_versions": 1200,
                    "genres": ["Rock"],
                    "styles": ["Prog Rock"],
                    "wikidata_genres": [],
                    "discogs_master_id": 10362,
                    "main_release_id": 367104,
                    "mb_release_group": "f5093c06-23e3-404f-aeaa-40f72885ee3a",
                    "mb_release_group_source": "musicbrainz",
                    "wikidata_qid": None,
                    "enwiki_url": None,
                    "cover_mb_release": None,
                    "cover_image_id": None,
                }])
            if "from discogs.release_track" in sql:
                return _FakeCur([{"release_id": 367104, "side_pos": "A1", "title": "Speak To Me", "duration": "1:30"}])
            if "from discogs.release_identifier" in sql:
                return _FakeCur([{"release_id": 367104, "type": "Matrix / Runout", "value": "SHVL 804 A-2", "description": "Side A"}])
            if "from musicbrainz.release where gid = any" in sql:
                return _FakeCur([{"gid": "11111111-2222-3333-4444-555555555555", "barcode": "077774600118"}])
            if "from discogs.release_company" in sql:
                return _FakeCur([{"release_id": 367104, "role": "Pressed By", "name": "EMI Records", "id": 99}])
            if "from derived.pressing_value" in sql:
                return _FakeCur([{"release_id": 367104, "field": "speed", "value": "33 ⅓ RPM", "rule_id": "speed_lp", "confidence": 0.99, "detail": None}])
            return _FakeCur([])

    monkeypatch.setattr(api, "_conn", lambda: _FakeConn())

    # Compact default pass: skips heavy sub-tables, deduplicates IDs, returns found + not_found cleanly
    r_compact = client.post("/v1/pressings/batch", json={"ids": [367104, 999999999, 367104]})
    assert r_compact.status_code == 200
    body = r_compact.json()
    assert body["requested"] == 2
    assert body["count"] == 1
    assert body["not_found"] == [999999999]
    item = body["found"][0]
    assert item["id"] == 367104
    assert item["label"] == [{"id": 2564, "name": "Harvest", "catno": "SHVL 804"}]
    assert item["flags"]["colored_vinyl"] is True
    assert item["flags"]["limited"] is True
    assert item["album"]["styles"] == ["Prog Rock"]
    assert "tracklist" not in item and "identifiers" not in item
    assert not any("release_track" in s or "release_identifier" in s for s in executed_sql)

    # Full include pass: queries requested expansions + MB barcode fallback
    r_full = client.post(
        "/v1/pressings/batch",
        json={"ids": [367104], "include": ["tracklist", "identifiers", "manufacturing", "derived"]},
    )
    assert r_full.status_code == 200
    full_item = r_full.json()["found"][0]
    assert full_item["tracklist"] == [{"position": "A1", "title": "Speak To Me", "duration": "1:30"}]
    assert full_item["identifiers"]["barcodes"] == ["077774600118"]
    assert full_item["identifiers"]["barcode_source"] == "musicbrainz"
    assert full_item["manufacturing"][0]["name"] == "EMI Records"
    assert full_item["derived"][0]["field"] == "speed"


def test_batch_albums_validation_normalization_and_tracklist(monkeypatch):
    monkeypatch.setattr(api, "limiter", RateLimiter(require_keys=False))
    client = TestClient(api.app, raise_server_exceptions=False)

    assert client.post("/v1/albums/batch", json={"ids": []}).status_code == 422
    assert client.post("/v1/albums/batch", json={"ids": ["bad-id"]}).status_code == 422
    assert client.post("/v1/albums/batch", json={"ids": [True]}).status_code == 422
    assert client.post("/v1/albums/batch", json={"ids": ["m1"] * 101}).status_code == 422

    class _FakeCur:
        def __init__(self, rows):
            self._rows = rows

        def fetchall(self):
            return self._rows

    class _FakeConn:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def execute(self, sql, params=None):
            if "from catalog.album a where a.id = any" in sql:
                return _FakeCur([{
                    "id": "m10362",
                    "kind": "discogs_master",
                    "release_type": "album",
                    "title": "The Dark Side Of The Moon",
                    "artist": "Pink Floyd",
                    "artist_ids": [45467],
                    "year": 1973,
                    "vinyl_versions": 1200,
                    "genres": ["Rock"],
                    "styles": ["Prog Rock"],
                    "wikidata_genres": [],
                    "discogs_master_id": 10362,
                    "main_release_id": 367104,
                    "mb_release_group": None,
                    "mb_release_group_source": None,
                    "wikidata_qid": None,
                    "enwiki_url": None,
                    "cover_mb_release": None,
                    "cover_image_id": None,
                }])
            if "from catalog.album_spotify_id" in sql:
                return _FakeCur([{"album_id": "m10362", "spotify_id": "4LH4d3cOWNNsVw41Gqt2kv"}])
            if "from discogs.release_track" in sql:
                return _FakeCur([{"release_id": 367104, "side_pos": "A1", "title": "Speak To Me", "duration": "1:30"}])
            return _FakeCur([])

    monkeypatch.setattr(api, "_conn", lambda: _FakeConn())
    r = client.post("/v1/albums/batch", json={"ids": [10362, "M10362", "m999999"], "include": ["tracklist"]})
    assert r.status_code == 200
    body = r.json()
    assert body["requested"] == 2
    assert body["count"] == 1
    assert body["not_found"] == ["m999999"]
    alb = body["found"][0]
    assert alb["id"] == "m10362"
    assert alb["artist_ids"] == [45467]
    assert alb["ids"]["spotify"] == "4LH4d3cOWNNsVw41Gqt2kv"
    assert alb["tracklist"][0]["title"] == "Speak To Me"


def test_artist_and_label_traversal_cursor_pagination_and_filters(monkeypatch):
    import psycopg

    monkeypatch.setattr(api, "limiter", RateLimiter(require_keys=False))
    client = TestClient(api.app, raise_server_exceptions=False)

    assert client.get("/v1/artists/0").status_code == 422
    assert client.get("/v1/labels/0").status_code == 422
    assert client.get("/v1/artists/45467/albums?year_min=2020&year_max=1990").status_code == 422
    assert client.get("/v1/artists/45467/albums?cursor=not-valid-base64!!!").status_code == 422
    assert client.get("/v1/labels/77074/pressings?cursor=not-valid-base64!!!").status_code == 422
    assert client.get("/v1/albums/m10362/pressings?color=%20%20").status_code == 422

    # Ensure publish.py includes both new catalog tables
    pub_tables = {t[0] for t in publish.TABLES}
    assert "catalog.artist" in pub_tables
    assert "catalog.label" in pub_tables

    seen_sql: list[tuple[str, object]] = []

    class _FakeCur:
        def __init__(self, rows):
            self._rows = rows

        def fetchone(self):
            return self._rows[0] if self._rows else None

        def fetchall(self):
            return self._rows

    class _FakeConn:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def transaction(self):
            return self

        def execute(self, sql, params=None):
            seen_sql.append((sql, params))
            if "from catalog.artist ar" in sql:
                return _FakeCur([{
                    "id": 45467, "name": "Pink Floyd", "name_clean": "Pink Floyd",
                    "album_count": 42, "pressing_count": 3200, "score": 0.95,
                }])
            if "from catalog.artist where id" in sql:
                return _FakeCur([{
                    "id": 45467, "name": "Pink Floyd", "name_clean": "Pink Floyd",
                    "album_count": 42, "pressing_count": 3200, "urls": ["https://pinkfloyd.com"],
                }])
            if "from catalog.album a" in sql and "artist_ids @>" in sql:
                return _FakeCur([
                    {
                        "id": "m10362", "kind": "discogs_master", "release_type": "album",
                        "title": "The Dark Side Of The Moon", "artist": "Pink Floyd", "artist_ids": [45467],
                        "year": 1973, "vinyl_versions": 1200, "genres": ["Rock"], "styles": ["Prog Rock"],
                        "wikidata_genres": [], "discogs_master_id": 10362, "main_release_id": 367104,
                        "mb_release_group": None, "mb_release_group_source": None,
                        "wikidata_qid": None, "enwiki_url": None, "cover_mb_release": None, "cover_image_id": None,
                    },
                    {
                        "id": "m11703", "kind": "discogs_master", "release_type": "album",
                        "title": "Wish You Were Here", "artist": "Pink Floyd", "artist_ids": [45467],
                        "year": 1975, "vinyl_versions": 800, "genres": ["Rock"], "styles": ["Prog Rock"],
                        "wikidata_genres": [], "discogs_master_id": 11703, "main_release_id": 400001,
                        "mb_release_group": None, "mb_release_group_source": None,
                        "wikidata_qid": None, "enwiki_url": None, "cover_mb_release": None, "cover_image_id": None,
                    },
                ])
            if "from catalog.label l" in sql:
                return _FakeCur([{
                    "id": 77074, "name": "Blue Note", "name_clean": "Blue Note",
                    "pressing_count": 15000, "parent_label_id": 26126, "parent_label_name": "EMI", "score": 1.0,
                }])
            if "from catalog.label where id" in sql:
                return _FakeCur([{
                    "id": 77074, "name": "Blue Note", "name_clean": "Blue Note",
                    "parent_label_id": 26126, "parent_label_name": "EMI",
                    "pressing_count": 15000, "urls": ["https://bluenote.com"],
                }])
            if "where parent_label_id =" in sql:
                return _FakeCur([{"id": 99999, "name_clean": "Blue Note Classic", "pressing_count": 120}])
            if "select count(*) as n from catalog.pressing p" in sql:
                return _FakeCur([{"n": 2}])
            if "from catalog.pressing p" in sql and "release_label rl" in sql:
                return _FakeCur([
                    {
                        "release_id": 1001, "album_id": "m500", "album_link": "discogs_master", "album_confidence": 1.0,
                        "artist": "Miles Davis", "title": "Blue Train", "country": "US", "year": 1958, "released": "1958",
                        "labels": ["Blue Note"], "label_ids": [77074], "catnos": ["BLP 1577"],
                        "descriptions": ["LP", "Mono"], "format_text": "Blue Vinyl", "plants": [],
                        "has_barcode": False, "runout_count": 2, "mb_release": None,
                    },
                    {
                        "release_id": 1002, "album_id": "m501", "album_link": "discogs_master", "album_confidence": 1.0,
                        "artist": "John Coltrane", "title": "Blue Train", "country": "US", "year": 1959, "released": "1959",
                        "labels": ["Blue Note"], "label_ids": [77074], "catnos": ["BST 81577"],
                        "descriptions": ["LP", "Stereo"], "format_text": "Blue Translucent", "plants": [],
                        "has_barcode": False, "runout_count": 2, "mb_release": None,
                    },
                ])
            return _FakeCur([])

    monkeypatch.setattr(api, "_conn", lambda: _FakeConn())

    r_as = client.get("/v1/artists?q=pink+floyd")
    assert r_as.status_code == 200
    assert r_as.json()["artists"][0]["id"] == 45467
    assert "s-maxage=3600" in r_as.headers.get("cache-control", "")

    r_a = client.get("/v1/artists/45467")
    assert r_a.status_code == 200 and r_a.json()["album_count"] == 42

    r_aa = client.get("/v1/artists/45467/albums?sort=popular&limit=1")
    assert r_aa.status_code == 200
    aa_body = r_aa.json()
    assert aa_body["total"] == 42
    assert aa_body["count"] == 1
    assert aa_body["has_more"] is True
    assert aa_body["next_cursor"] is not None
    # Passing cursor with mismatched sort fails cleanly with 422
    assert client.get(f"/v1/artists/45467/albums?sort=year_desc&cursor={aa_body['next_cursor']}").status_code == 422
    # Passing cursor with matching sort succeeds
    assert client.get(f"/v1/artists/45467/albums?sort=popular&limit=1&cursor={aa_body['next_cursor']}").status_code == 200

    r_l = client.get("/v1/labels/77074")
    assert r_l.status_code == 200
    assert r_l.json()["parent_label"]["id"] == 26126
    assert r_l.json()["sublabels"][0]["id"] == 99999

    r_lp = client.get("/v1/labels/77074/pressings?country=US&colored=true&color=blue&limit=1")
    assert r_lp.status_code == 200
    lp_body = r_lp.json()
    assert lp_body["total"] == 2
    assert lp_body["has_more"] is True
    assert lp_body["next_cursor"] is not None
    assert lp_body["filters"]["colored"] is True
    assert lp_body["filters"]["color"] == "blue"
    assert any("format_text ~*" in sql and "format_text ilike" in sql for sql, _ in seen_sql)

    # Graceful 503 when catalog.artist table is not migrated/published yet
    class _MissingTableConn:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def execute(self, sql, params=None):
            raise psycopg.errors.UndefinedTable('relation "catalog.artist" does not exist')

    monkeypatch.setattr(api, "_conn", lambda: _MissingTableConn())
    r_503 = client.get("/v1/artists/45467")
    assert r_503.status_code == 503
    assert r_503.headers.get("retry-after") == "60"


def test_llms_txt_and_new_telemetry_routes(monkeypatch):
    from openvinyl import telemetry

    monkeypatch.setattr(api, "limiter", RateLimiter(require_keys=False))
    client = TestClient(api.app, raise_server_exceptions=False)

    r = client.get("/llms.txt")
    assert r.status_code == 200
    assert "text/plain" in r.headers.get("content-type", "")
    assert "s-maxage=3600" in r.headers.get("cache-control", "")
    assert "https://api.openvinyl.dev/openapi.json" in r.text
    assert "/v1/pressings/batch" in r.text
    assert "CC0" in r.text

    def _fake_req(path: str, qs: str = ""):
        qp = dict(part.split("=", 1) for part in qs.split("&") if "=" in part)
        return type("Req", (), {
            "url": type("U", (), {"path": path})(),
            "scope": {},
            "query_params": qp,
        })()

    assert telemetry.normalize_route(_fake_req("/v1/pressings/batch")) == ("rest", "/v1/pressings/batch")
    assert telemetry.normalize_route(_fake_req("/v1/albums/batch")) == ("rest", "/v1/albums/batch")
    assert telemetry.normalize_route(_fake_req("/v1/artists/45467")) == ("rest", "/v1/artists/{artist_id}")
    assert telemetry.normalize_route(_fake_req("/v1/artists/45467/albums")) == ("rest", "/v1/artists/{artist_id}/albums")
    assert telemetry.normalize_route(_fake_req("/v1/labels/77074")) == ("rest", "/v1/labels/{label_id}")
    assert telemetry.normalize_route(_fake_req("/v1/labels/77074/pressings")) == ("rest", "/v1/labels/{label_id}/pressings")
    assert telemetry.infer_query_mode(_fake_req("/v1/pressings/batch"), "/v1/pressings/batch", None) == "batch_pressings"
    assert telemetry.infer_query_mode(_fake_req("/v1/albums/batch"), "/v1/albums/batch", None) == "batch_albums"
    assert telemetry.infer_query_mode(_fake_req("/v1/artists/45467/albums", "sort=year_desc"), "/v1/artists/{artist_id}/albums", None) == "artist_albums:year_desc"
    assert telemetry.infer_query_mode(_fake_req("/v1/labels/77074/pressings", "sort=year_asc"), "/v1/labels/{label_id}/pressings", None) == "label_pressings:year_asc"


def test_album_search_rank_formula_balances_popularity_and_exact_matches(monkeypatch):
    monkeypatch.setattr(api, "limiter", RateLimiter(require_keys=False))
    seen_sql: list[str] = []

    class _FakeCur:
        def fetchall(self):
            return []

    class _FakeTx:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    class _FakeConn:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def transaction(self):
            return _FakeTx()

        def execute(self, sql, params=None):
            seen_sql.append(str(sql))
            return _FakeCur()

    monkeypatch.setattr(api, "_conn", lambda: _FakeConn())
    client = TestClient(api.app, raise_server_exceptions=False)

    assert client.get("/v1/albums?q=smashing+pumpkins").status_code == 200
    assert client.get("/v1/albums/match?q=smashing+pumpkins").status_code == 200

    rank_queries = [s for s in seen_sql if "as rank" in s]
    assert len(rank_queries) == 2
    for q in rank_queries:
        assert "0.12 * similarity(n.q, n.t)" in q
        assert "case when n.q = n.t then 0.25 else 0 end" in q
        assert "0.12 * ln(1 + a.vinyl_versions)" in q
        assert "case when a.release_type = 'album' then 0.06 else 0 end" in q


def test_discogs_drop_paths_inlined_and_keyed_db_blip_returns_503(monkeypatch):
    import base64
    import json
    import psycopg
    from openvinyl import discogs

    assert discogs.drop_paths("artists") == []
    assert discogs.drop_paths("labels") == [["contactinfo"]]
    assert len(discogs.drop_paths("masters")) == 5
    assert len(discogs.drop_paths("releases")) == 7

    # Keyed request hitting OperationalError during limiter.check must return 503 + Retry-After, not 500.
    class _BrokenLimiter:
        def check(self, *args, **kwargs):
            raise psycopg.OperationalError("connection refused")

    monkeypatch.setattr(api, "limiter", _BrokenLimiter())
    client = TestClient(api.app, raise_server_exceptions=False)
    r = client.get("/v1/albums?q=pink+floyd", headers={"Authorization": "Bearer ov_live_fake"})
    assert r.status_code == 503
    assert r.headers.get("retry-after") == "2"

    # Boolean pagination cursors must fail cleanly with 422 instead of passing isinstance(..., int).
    monkeypatch.setattr(api, "limiter", RateLimiter(require_keys=False))
    bad_cursor = base64.urlsafe_b64encode(json.dumps({"s": "popular", "id": "m1", "v": True}).encode()).decode().rstrip("=")
    assert client.get(f"/v1/artists/45467/albums?sort=popular&cursor={bad_cursor}").status_code == 422
    bad_label_cursor = base64.urlsafe_b64encode(json.dumps({"s": "id", "id": True}).encode()).decode().rstrip("=")
    assert client.get(f"/v1/labels/77074/pressings?sort=id&cursor={bad_label_cursor}").status_code == 422


def test_open_pool_omits_startup_options_on_pooled_or_vercel_urls(monkeypatch):
    from openvinyl import db as ov_db

    captured: list[dict] = []

    class _FakePool:
        closed = False
        check_connection = staticmethod(lambda conn: None)

        def __init__(self, url, **kwargs):
            captured.append({"url": url, "kwargs": kwargs})

        def close(self):
            self.closed = True

    monkeypatch.setattr(ov_db, "ConnectionPool", _FakePool)
    monkeypatch.setattr(ov_db, "_pool", None)
    monkeypatch.setenv("DATABASE_URL", "postgresql://user:pw@ep-test-pooler.us-east-2.aws.neon.tech/neondb")
    monkeypatch.delenv("VERCEL", raising=False)

    ov_db.open_pool()
    assert len(captured) == 1
    conn_kw = captured[0]["kwargs"].get("kwargs", {})
    assert "options" not in conn_kw
    assert conn_kw.get("prepare_threshold") is None
    assert conn_kw.get("connect_timeout") == 5
    ov_db.close_pool()



