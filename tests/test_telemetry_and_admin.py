"""Tests for Open Vinyl API telemetry, error classification, and hidden /v1/admin/* routes."""

from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient
from starlette.requests import Request

from openvinyl import admin, api, keys, publish, telemetry


def _make_request(
    path: str = "/v1/albums",
    query: str = "",
    method: str = "GET",
    headers: dict[str, str] | None = None,
) -> Request:
    raw_headers = [(k.lower().encode(), v.encode()) for k, v in (headers or {}).items()]
    return Request({
        "type": "http",
        "method": method,
        "path": path,
        "query_string": query.encode(),
        "headers": raw_headers,
        "client": ("127.0.0.1", 12345),
    })


def test_hash_caller_ip_never_exposes_raw_ip(monkeypatch):
    monkeypatch.setenv("OPENVINYL_TELEMETRY_SALT", "salt-alpha")
    h1 = telemetry.hash_caller_ip("203.0.113.42")
    h2 = telemetry.hash_caller_ip("203.0.113.42")
    h3 = telemetry.hash_caller_ip("203.0.113.43")
    assert h1 == h2
    assert h1 != h3
    assert h1.startswith("anon:")
    assert "203.0.113.42" not in h1

    monkeypatch.setenv("OPENVINYL_TELEMETRY_SALT", "salt-beta")
    assert telemetry.hash_caller_ip("203.0.113.42") != h1


def test_header_parsers_and_ua_classification():
    req = _make_request(
        headers={
            "Origin": "https://cr8d.app/secret/path?token=abc",
            "User-Agent": "cr8d/2.1 (+https://cr8d.app)",
            "X-Vercel-IP-Country": "us",
            "X-Vercel-IP-Country-Region": "TX",
            "X-Vercel-IP-AS-Number": "16509",
        }
    )
    assert telemetry.parse_origin_host(req) == "cr8d.app"
    assert telemetry.parse_vercel_geo(req) == ("US", "TX", "AS16509")
    assert telemetry.classify_user_agent(req.headers["user-agent"])[0] == "cr8d"

    assert telemetry.classify_user_agent("curl/8.7.1")[0] == "curl"
    assert telemetry.classify_user_agent("python-httpx/0.28.1")[0] == "python"
    assert telemetry.classify_user_agent("Claude-MCP-Client/1.0")[0] == "mcp:claude"
    assert telemetry.classify_user_agent("ChatGPT-User/1.0")[0] == "mcp:chatgpt"
    assert telemetry.classify_user_agent("Antigravity/2.4")[0] == "mcp:antigravity"
    assert telemetry.classify_user_agent("Muse/1.2")[0] == "mcp:muse"
    assert telemetry.classify_user_agent("Cursor/0.50")[0] == "mcp:cursor"
    assert telemetry.classify_user_agent("ClaudeBot/1.0")[0] == "bot"
    assert telemetry.classify_user_agent("GPTBot/1.0")[0] == "bot"
    assert telemetry.classify_user_agent("Mozilla/5.0 Chrome/131.0 Safari/537.36")[0] == "browser"
    assert telemetry.classify_user_agent("AhrefsBot/7.0")[0] == "bot"
    assert telemetry.classify_user_agent("SentinelOracle/0.1 (+https://glimind.com/opt-out; liveness-only, never invokes tools)")[0] == "bot"
    assert telemetry.classify_user_agent("mcpbeat/0.1 (+https://mcpbeat.com/bot/; liveness check)")[0] == "bot"
    assert telemetry.classify_user_agent("alalanet-prober/1.0 (+https://alalanet.com/prober)")[0] == "bot"
    assert telemetry.classify_user_agent("")[0] == "empty"

    # Per-platform MCP attribution via ?client=, X-OV-Client, Origin, and generic fallback.
    muse_req = _make_request("/mcp", "client=muse", method="POST", headers={"User-Agent": "undici"})
    assert telemetry.classify_client(muse_req, "mcp", None)[0] == "mcp:muse"

    agy_req = _make_request("/mcp", method="POST", headers={"X-OV-Client": "antigravity", "User-Agent": "Go-http-client/2.0"})
    assert telemetry.classify_client(agy_req, "mcp", None)[0] == "mcp:antigravity"

    # Specific UA beats generic ?client=plugin, while generic UA falls back to mcp:plugin.
    claude_plugin = _make_request("/mcp", "client=plugin", method="POST", headers={"User-Agent": "Claude-Code/2.0"})
    assert telemetry.classify_client(claude_plugin, "mcp", None)[0] == "mcp:claude"
    generic_plugin = _make_request("/mcp", "client=plugin", method="POST", headers={"User-Agent": "undici"})
    assert telemetry.classify_client(generic_plugin, "mcp", None)[0] == "mcp:plugin"

    # Origin fallback when UA is generic; unknown ?client= values are ignored (bounded cardinality).
    origin_req = _make_request("/mcp", "client=evil_unbounded_tag", method="POST", headers={"User-Agent": "undici"})
    assert telemetry.classify_client(origin_req, "mcp", "claude.ai")[0] == "mcp:claude"
    bare_mcp = _make_request("/mcp", "client=evil_unbounded_tag", method="POST", headers={"User-Agent": "undici"})
    assert telemetry.classify_client(bare_mcp, "mcp", None)[0] == "mcp:other"


def test_route_normalization_and_query_modes():
    assert telemetry.normalize_route(_make_request("/v1/albums/m10362")) == ("rest", "/v1/albums/{album_id}")
    assert telemetry.normalize_route(_make_request("/v1/albums/m10362/pressings")) == (
        "rest",
        "/v1/albums/{album_id}/pressings",
    )
    assert telemetry.normalize_route(_make_request("/v1/pressings/383812")) == ("rest", "/v1/pressings/{release_id}")
    assert telemetry.normalize_route(_make_request("/wp-login.php")) == ("other", "/non-api")
    assert telemetry.normalize_route(_make_request("/mcp")) == ("mcp", "/mcp")
    assert telemetry.normalize_route(_make_request("/v1/admin/overview")) == ("admin", "/v1/admin")

    assert telemetry.infer_query_mode(_make_request("/v1/albums", "barcode=012345678901"), "/v1/albums", None) == "barcode"
    assert telemetry.infer_query_mode(_make_request("/v1/albums", "q=radiohead"), "/v1/albums", None) == "text"
    assert telemetry.infer_query_mode(_make_request("/v1/albums", "isrc=USUM71502498"), "/v1/albums", None) == "isrc"
    assert telemetry.infer_query_mode(_make_request("/v1/albums/discover", "sort=recent"), "/v1/albums/discover", None) == "discover:recent"
    assert telemetry.infer_query_mode(_make_request("/mcp"), "/mcp", "lookup_barcode") == "mcp:lookup_barcode"


def test_should_record_filters_health_and_healthy_admin_but_keeps_probes():
    healthy_admin = telemetry.build_event(_make_request("/v1/admin/overview"), client_ip="1.2.3.4", status_code=200, duration_ms=10)
    assert not telemetry.should_record(healthy_admin)

    denied_admin = telemetry.build_event(_make_request("/v1/admin/overview"), client_ip="1.2.3.4", status_code=403, duration_ms=3)
    assert telemetry.should_record(denied_admin)
    assert denied_admin.error_code == "admin_denied"

    healthy_ping = telemetry.build_event(_make_request("/v1/health"), client_ip="1.2.3.4", status_code=200, duration_ms=5)
    assert not telemetry.should_record(healthy_ping)

    broken_ping = telemetry.build_event(_make_request("/v1/health"), client_ip="1.2.3.4", status_code=503, duration_ms=50)
    assert telemetry.should_record(broken_ping)

    scanner_404 = telemetry.build_event(_make_request("/.env"), client_ip="1.2.3.4", status_code=404, duration_ms=2)
    assert telemetry.should_record(scanner_404)
    assert scanner_404.route == "/non-api"
    assert scanner_404.error_code == "scanner_404"


def test_write_event_is_fail_open(monkeypatch):
    def boom(*_args, **_kwargs):
        raise RuntimeError("db down")

    monkeypatch.setattr(telemetry.db, "connection", boom)
    ev = telemetry.build_event(_make_request("/v1/albums", "q=miles"), client_ip="198.51.100.2", status_code=200, duration_ms=12)
    # Must never raise
    telemetry.write_event(ev)


def test_middleware_captures_401_429_and_403_events(monkeypatch):
    captured: list[telemetry.TelemetryEvent] = []
    monkeypatch.setenv("OPENVINYL_TELEMETRY", "1")
    monkeypatch.setenv("OPENVINYL_TELEMETRY_SALT", "test-salt")
    monkeypatch.setenv("OPENVINYL_ADMIN_TOKEN", "top-secret-admin")
    monkeypatch.setattr(telemetry, "write_event", lambda ev: captured.append(ev))
    admin.reset_auth_bruteforce()

    client = TestClient(api.app, raise_server_exceptions=False)

    # 1. Invalid key prefix -> 401 invalid_key
    r1 = client.get("/v1/albums?q=miles", headers={"Authorization": "Bearer sk_wrong", "X-Vercel-IP-Country": "CA"})
    assert r1.status_code == 401
    assert captured and captured[-1].status_code == 401
    assert captured[-1].error_code == "invalid_key"
    assert captured[-1].country == "CA"

    # 2. Unauthorized admin probe -> 403 admin_denied
    r2 = client.get("/v1/admin/overview", headers={"X-Admin-Token": "nope"})
    assert r2.status_code == 403
    assert captured[-1].status_code == 403
    assert captured[-1].error_code == "admin_denied"

    # 3. Validation error -> 422 validation_error
    r3 = client.get("/v1/albums?q=%20%20")
    assert r3.status_code == 422
    assert captured[-1].status_code == 422
    assert captured[-1].error_code == "validation_error"


def test_upstash_fallback_flagged_in_rate_limiter():
    class FailingUpstash:
        def increment(self, *_args, **_kwargs):
            raise OSError("upstash timeout")

    lim = keys.RateLimiter(require_keys=False, upstash=FailingUpstash())
    lim._ensure_flusher = lambda: None
    d = lim.check(None, "203.0.113.9")
    assert d.allowed
    assert d.upstash_fallback is True


def test_admin_routes_hidden_from_openapi():
    # Force rebuild of OpenAPI schema to ensure /v1/admin/* never leaks
    api.app.openapi_schema = None
    spec = api.app.openapi()
    admin_paths = [p for p in spec["paths"] if p.startswith("/v1/admin")]
    assert admin_paths == []


def test_admin_fail_closed_and_bruteforce_throttle(monkeypatch):
    admin.reset_auth_bruteforce()
    client = TestClient(api.app, raise_server_exceptions=False)

    # Unset token -> 403 fail-closed
    monkeypatch.delenv("OPENVINYL_ADMIN_TOKEN", raising=False)
    assert client.get("/v1/admin/overview").status_code == 403

    monkeypatch.setenv("OPENVINYL_ADMIN_TOKEN", "correct-token")
    admin.reset_auth_bruteforce()
    for _ in range(admin._AUTH_MAX_FAILS):
        r = client.get("/v1/admin/overview", headers={"X-Admin-Token": "wrong", "X-Real-IP": "198.51.100.77"})
        assert r.status_code == 403

    # 11th attempt from same IP is rate-limited with 429
    r_block = client.get("/v1/admin/overview", headers={"X-Admin-Token": "correct-token", "X-Real-IP": "198.51.100.77"})
    assert r_block.status_code == 429
    admin.reset_auth_bruteforce()


class _FakeResult:
    def __init__(self, rows=None, row=None, rowcount=1):
        self._rows = rows if rows is not None else []
        self._row = row
        self.rowcount = rowcount

    def fetchone(self):
        return self._row

    def fetchall(self):
        return self._rows


class _FakeConn:
    def __init__(self, handler):
        self._handler = handler
        self.committed = False

    def execute(self, sql, params=None):
        return self._handler(sql, params)

    def commit(self):
        self.committed = True

    @contextmanager
    def transaction(self):
        yield self


def test_admin_overview_and_key_management_endpoints(monkeypatch):
    admin.reset_auth_bruteforce()
    monkeypatch.setenv("OPENVINYL_ADMIN_TOKEN", "admin-secret")

    now = datetime.now(timezone.utc)

    def handler(sql: str, params=None):
        if params is None:
            assert "%%" not in sql, f"unescaped %% in parameterless SQL: {sql}"
        s = " ".join(sql.lower().split())
        if "count(*) filter (where surface = 'rest')" in s:
            return _FakeResult(row={
                "total_requests": 120,
                "rest_requests": 100,
                "mcp_requests": 20,
                "status_2xx": 110,
                "status_4xx": 8,
                "status_429": 3,
                "status_5xx": 2,
                "mcp_errors": 1,
                "upstash_fallbacks": 0,
                "db_503": 1,
                "zero_hits": 12,
                "lookup_total": 80,
                "p50_ms": 42,
                "p95_ms": 210,
                "max_ms": 640,
                "active_keys": 3,
                "active_anonymous": 14,
            })
        if "from account.api_key k" in s and "active_total" in s:
            return _FakeResult(row={"active_total": 4, "all_total": 5, "developers_total": 3})
        if "from ops.api_rollup_hourly" in s:
            return _FakeResult(rows=[{
                "ts": now,
                "requests": 120,
                "cr8d_requests": 70,
                "rest_requests": 100,
                "mcp_requests": 20,
                "status_4xx": 5,
                "status_429": 3,
                "status_5xx": 2,
                "mcp_errors": 1,
            }])
        if "mode() within group" in s:
            return _FakeResult(rows=[
                {
                    "key_id": 1,
                    "key_name": "cr8d-prod",
                    "key_prefix": "ov_live_cr8d1234",
                    "developer_name": "cr8d",
                    "developer_email": "hello@cr8d.app",
                    "plan": "partner",
                    "client_family": "cr8d",
                    "origin_host": None,
                    "label": None,
                    "requests": 70,
                    "errors": 1,
                    "limited": 0,
                    "callers": 1,
                    "avg_ms": 38,
                    "last_seen": now,
                    "top_route": "/v1/albums",
                },
                {
                    "key_id": None,
                    "key_name": None,
                    "key_prefix": None,
                    "developer_name": None,
                    "developer_email": None,
                    "plan": "anonymous",
                    "client_family": "mcp:claude",
                    "origin_host": "claude.ai",
                    "user_agent_short": "Claude-MCP-Client/1.0",
                    "label": None,
                    "requests": 20,
                    "errors": 0,
                    "limited": 0,
                    "callers": 4,
                    "avg_ms": 55,
                    "last_seen": now,
                    "top_route": "/mcp",
                },
                {
                    "key_id": None,
                    "key_name": None,
                    "key_prefix": None,
                    "developer_name": None,
                    "developer_email": None,
                    "plan": "anonymous",
                    "client_family": "other",
                    "origin_host": None,
                    "user_agent_short": "Musicroma/1.0 (+https://musicroma.com)",
                    "label": None,
                    "requests": 15,
                    "errors": 0,
                    "limited": 0,
                    "callers": 1,
                    "avg_ms": 48,
                    "last_seen": now,
                    "top_route": "/v1/albums",
                },
                {
                    "key_id": None,
                    "key_name": None,
                    "key_prefix": None,
                    "developer_name": None,
                    "developer_email": None,
                    "plan": "anonymous",
                    "client_family": "other",
                    "origin_host": None,
                    "user_agent_short": "SentinelOracle/0.1 (+https://glimind.com/opt-out; liveness-only, never invokes tools)",
                    "label": None,
                    "requests": 10,
                    "errors": 0,
                    "limited": 0,
                    "callers": 1,
                    "avg_ms": 12,
                    "last_seen": now,
                    "top_route": "/mcp",
                },
            ])
        if "from ops.api_request_event" in s and "limit 6" in s:
            return _FakeResult(rows=[{"status_code": 429, "error_code": "rate_limit_minute", "route": "/v1/albums", "count": 3, "callers": 2, "last_seen": now}])
        if "from ops.ingest_run" in s:
            return _FakeResult(rows=[{"source": "discogs", "entity": "releases", "dump_date": "2026-12-01", "status": "succeeded", "finished_at": now}])
        if "from account.plan where name" in s:
            return _FakeResult(row={"?column?": 1} if params and params[0] in ("free", "partner") else None)
        if "insert into account.developer" in s:
            return _FakeResult(row={"id": 7, "email": params[0], "name": params[1], "plan": params[2]})
        if "insert into account.api_key" in s:
            return _FakeResult(row={"id": 42, "name": params[1], "prefix": params[2], "created_at": now})
        if "update account.api_key" in s:
            return _FakeResult(row={"id": params[0], "prefix": "ov_live_12345678", "revoked_at": now})
        if "insert into ops.caller_label" in s:
            return _FakeResult(row={"match_type": params[0], "match_value": params[1], "label": params[2], "notes": params[3], "updated_at": now})
        return _FakeResult(rows=[], row=None)

    @contextmanager
    def fake_conn():
        yield _FakeConn(handler)

    monkeypatch.setattr(admin, "_conn", fake_conn)
    client = TestClient(api.app, raise_server_exceptions=False)
    hdr = {"X-Admin-Token": "admin-secret"}

    ov = client.get("/v1/admin/overview?window=24h", headers=hdr)
    assert ov.status_code == 200
    assert ov.headers["cache-control"] == "private, no-store"
    body = ov.json()
    assert body["kpis"]["total_requests"] == 120
    assert body["kpis"]["p95_ms"] == 210
    assert body["health"]["catalog_stale"] is False
    assert len(body["consumers"]) == 4
    assert body["consumers"][0]["name"] == "cr8d"
    assert body["consumers"][0]["kind"] == "first_party"
    assert body["consumers"][1]["name"] == "Claude (MCP)"
    assert body["consumers"][1]["kind"] == "mcp"
    assert body["consumers"][2]["name"] == "Musicroma"
    assert body["consumers"][2]["kind"] == "external_app"
    assert body["consumers"][3]["name"] == "SentinelOracle"
    assert body["consumers"][3]["kind"] == "bot"

    # 1h window query must use mod(...) without unescaped %% when executed without params
    ov_1h = client.get("/v1/admin/overview?window=1h", headers=hdr)
    assert ov_1h.status_code == 200

    # Invalid window -> 422
    assert client.get("/v1/admin/overview?window=999d", headers=hdr).status_code == 422

    # Create API key
    ck = client.post(
        "/v1/admin/keys",
        headers=hdr,
        json={"email": "dev@example.com", "developer_name": "Dev", "key_name": "prod", "plan": "partner"},
    )
    assert ck.status_code == 201
    created = ck.json()
    assert created["key"].startswith("ov_live_")
    assert created["developer"]["plan"] == "partner"

    # Unknown plan -> 422
    bad_plan = client.post(
        "/v1/admin/keys",
        headers=hdr,
        json={"email": "dev@example.com", "key_name": "prod", "plan": "nonexistent"},
    )
    assert bad_plan.status_code == 422

    # Revoke key
    rv = client.post("/v1/admin/keys/42/revoke", headers=hdr)
    assert rv.status_code == 200 and rv.json()["revoked"] is True

    # Upsert caller label (normalizes ASN prefix)
    lb = client.put(
        "/v1/admin/labels",
        headers=hdr,
        json={"match_type": "asn", "match_value": "16509", "label": "AWS Scraper", "notes": "Watched"},
    )
    assert lb.status_code == 200
    assert lb.json()["label"]["match_value"] == "AS16509"


def test_publish_never_touches_ops_telemetry_tables():
    published_names = {t[0] for t in publish.TABLES}
    assert "ops.api_request_event" not in published_names
    assert "ops.api_rollup_hourly" not in published_names
    assert "ops.caller_label" not in published_names
