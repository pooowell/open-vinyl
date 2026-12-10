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
