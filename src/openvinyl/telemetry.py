"""Serverless-safe API request telemetry for Open Vinyl.

Captures structured operational metadata for every REST and MCP request:
- Where requests come from: API key id, salted HMAC-SHA256 anonymous fingerprint
  (never raw IP), Vercel edge geo/ASN headers, Origin/Referer host, normalized User-Agent.
- Where requests go to: normalized FastAPI route template, query mode, MCP tool name,
  duration_ms, HTTP status code, domain error classification, and zero-hit catalog misses.

Writes execute in a Starlette BackgroundTask (after response bytes flush, before a
Vercel Fluid Compute invocation terminates) in a single fail-open Postgres transaction
with a strict 500ms statement timeout so telemetry can never slow or break live requests.
"""

from __future__ import annotations

import contextvars
import hashlib
import hmac
import os
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlparse

from fastapi import Request

from openvinyl import db

RETENTION_DAYS = 30
_WRITE_TIMEOUT_MS = 500

# Per-request context populated by route handlers or MCP tool calls.
@dataclass
class RequestOutcome:
    result_count: int | None = None
    mcp_tool: str | None = None
    mcp_error: bool = False
    error_code: str | None = None
    error_detail: str | None = None


_outcome_var: contextvars.ContextVar[RequestOutcome | None] = contextvars.ContextVar(
    "openvinyl_request_outcome", default=None
)


def begin_request_context() -> tuple[contextvars.Token[RequestOutcome | None], RequestOutcome]:
    ctx = RequestOutcome()
    return _outcome_var.set(ctx), ctx


def reset_request_context(token: contextvars.Token[RequestOutcome | None]) -> None:
    _outcome_var.reset(token)


def record_result_count(count: int | None) -> None:
    if (ctx := _outcome_var.get()) is not None and count is not None:
        ctx.result_count = max(0, int(count))


def record_mcp_tool(tool_name: str, *, is_error: bool = False, error_detail: str | None = None,
                    result_count: int | None = None) -> None:
    if (ctx := _outcome_var.get()) is not None:
        ctx.mcp_tool = tool_name[:80]
        if is_error:
            ctx.mcp_error = True
            ctx.error_code = "mcp_tool_error"
            if error_detail:
                ctx.error_detail = _truncate(error_detail, 240)
        if result_count is not None:
            ctx.result_count = max(0, int(result_count))


def record_error(error_code: str, detail: str | None = None) -> None:
    if (ctx := _outcome_var.get()) is not None:
        ctx.error_code = error_code[:64]
        if detail:
            ctx.error_detail = _truncate(detail, 240)


def is_enabled() -> bool:
    """Return True when telemetry persistence is enabled for this process."""
    flag = os.environ.get("OPENVINYL_TELEMETRY", "").strip().lower()
    if flag in ("0", "false", "no", "off"):
        return False
    if flag in ("1", "true", "yes", "on"):
        return True
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return False
    return bool(os.environ.get("VERCEL") or os.environ.get("DATABASE_URL"))


def _truncate(text: str | None, limit: int) -> str | None:
    if not text:
        return None
    cleaned = " ".join(str(text).split())
    return cleaned[:limit] if cleaned else None


def _telemetry_salt() -> str:
    return (
        os.environ.get("OPENVINYL_TELEMETRY_SALT", "").strip()
        or os.environ.get("OPENVINYL_ADMIN_TOKEN", "").strip()
        or "openvinyl-local-telemetry"
    )


def hash_caller_ip(ip: str) -> str:
    """Derive a non-reversible, per-deployment anonymous caller fingerprint (never raw IP)."""
    digest = hmac.new(_telemetry_salt().encode("utf-8"), ip.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"anon:{digest[:16]}"


def parse_origin_host(request: Request) -> str | None:
    """Extract only the normalized hostname[:port] from Origin or Referer (never paths/queries)."""
    for header in ("origin", "referer"):
        raw = (request.headers.get(header) or "").strip()
        if not raw or raw.lower() == "null":
            continue
        try:
            parsed = urlparse(raw)
            host = (parsed.netloc or "").strip().lower()
            if host:
                return host[:120]
        except Exception:
            continue
    return None


_MCP_CLIENT_ALIASES: dict[str, str] = {
    "claude": "mcp:claude",
    "claude-ai": "mcp:claude",
    "claude-code": "mcp:claude",
    "claude-desktop": "mcp:claude",
    "anthropic": "mcp:claude",
    "chatgpt": "mcp:chatgpt",
    "openai": "mcp:chatgpt",
    "codex": "mcp:codex",
    "antigravity": "mcp:antigravity",
    "agy": "mcp:antigravity",
    "muse": "mcp:muse",
    "muse-code": "mcp:muse",
    "meta-muse": "mcp:muse",
    "cursor": "mcp:cursor",
    "vscode": "mcp:vscode",
    "copilot": "mcp:vscode",
    "github-copilot": "mcp:vscode",
    "windsurf": "mcp:windsurf",
    "codeium": "mcp:windsurf",
    "cline": "mcp:cline",
    "zed": "mcp:zed",
    "glama": "mcp:directory",
    "pulsemcp": "mcp:directory",
    "smithery": "mcp:directory",
    "inspector": "mcp:directory",
    "plugin": "mcp:plugin",
    "agent-plugin": "mcp:plugin",
}

_MCP_ORIGIN_HOSTS: tuple[tuple[str, str], ...] = (
    ("claude.ai", "mcp:claude"),
    ("anthropic.com", "mcp:claude"),
    ("chatgpt.com", "mcp:chatgpt"),
    ("openai.com", "mcp:chatgpt"),
    ("antigravity.google", "mcp:antigravity"),
    ("muse.ai", "mcp:muse"),
    ("cursor.sh", "mcp:cursor"),
    ("cursor.com", "mcp:cursor"),
    ("glama.ai", "mcp:directory"),
    ("pulsemcp.com", "mcp:directory"),
    ("smithery.ai", "mcp:directory"),
)

_MCP_UA_PATTERNS: tuple[tuple[str, str], ...] = (
    ("claude", "mcp:claude"),
    ("anthropic", "mcp:claude"),
    ("chatgpt", "mcp:chatgpt"),
    ("openai-mcp", "mcp:chatgpt"),
    ("codex", "mcp:codex"),
    ("antigravity", "mcp:antigravity"),
    ("muse-code", "mcp:muse"),
    ("muse/", "mcp:muse"),
    ("meta-muse", "mcp:muse"),
    ("cursor", "mcp:cursor"),
    ("windsurf", "mcp:windsurf"),
    ("cline", "mcp:cline"),
    ("zed/", "mcp:zed"),
    ("vscode", "mcp:vscode"),
    ("copilot", "mcp:vscode"),
)


def classify_user_agent(ua: str | None) -> tuple[str, str | None]:
    """Map raw User-Agent to a compact client family plus a truncated safe snippet."""
    short = _truncate(ua, 120)
    if not short:
        return "empty", None
    low = short.lower()
    if "cr8d" in low:
        return "cr8d", short
    if "openvinyl" in low or "ov-cli" in low or low.startswith("ov/"):
        return "ov-cli", short
    # Catch web crawlers, bots, and MCP liveness probers before generic substring checks.
    if any(
        k in low
        for k in (
            "bot",
            "crawler",
            "spider",
            "scraper",
            "ahrefs",
            "semrush",
            "gptbot",
            "claudebot",
            "bytespider",
            "uptime",
            "liveness",
            "prober",
            "healthcheck",
            "sentineloracle",
            "mcpbeat",
            "contextdog",
        )
    ):
        return "bot", short
    for token, family in _MCP_UA_PATTERNS:
        if token in low:
            return family, short
    if "mcp" in low:
        return "mcp:other", short
    if low.startswith("curl/"):
        return "curl", short
    if any(k in low for k in ("python", "httpx", "requests/", "aiohttp", "urllib")):
        return "python", short
    if any(k in low for k in ("node", "undici", "axios", "got/", "bun/", "deno/")):
        return "node", short
    if "go-http-client" in low:
        return "go", short
    if "mozilla/" in low and any(b in low for b in ("chrome/", "safari/", "firefox/", "edg/")):
        return "browser", short
    return "other", short


def classify_client(request: Request, surface: str, origin_host: str | None) -> tuple[str, str | None]:
    """Resolve client_family with per-harness attribution for MCP traffic (bounded cardinality)."""
    ua_family, ua_short = classify_user_agent(request.headers.get("user-agent"))
    if surface != "mcp":
        return ua_family, ua_short

    # 1. Explicit allowlisted client tag via ?client=<name> or X-OV-Client header.
    raw_tag = (request.query_params.get("client") or request.headers.get("x-ov-client") or "").strip().lower()
    tagged = _MCP_CLIENT_ALIASES.get(raw_tag)
    if tagged and tagged != "mcp:plugin":
        return tagged, ua_short

    # 2. Specific harness identified in User-Agent (beats generic ?client=plugin).
    if ua_family.startswith("mcp:") and ua_family not in ("mcp:other", "mcp:plugin"):
        return ua_family, ua_short

    # 3. Known harness Origin / Referer host (e.g., claude.ai, chatgpt.com, muse.ai).
    if origin_host:
        host = origin_host.split(":", 1)[0].lower()
        for suffix, family in _MCP_ORIGIN_HOSTS:
            if host == suffix or host.endswith(f".{suffix}"):
                return family, ua_short

    # 4. Generic plugin tag (?client=plugin) or fallback for generic HTTP libraries on /mcp.
    if tagged:
        return tagged, ua_short
    if ua_family in ("empty", "other", "node", "python", "go", "curl", "browser"):
        return "mcp:other", ua_short
    return ua_family, ua_short


def parse_vercel_geo(request: Request) -> tuple[str | None, str | None, str | None]:
    """Read free Vercel Edge geo/network headers (country, region, ASN)."""
    country = _truncate(request.headers.get("x-vercel-ip-country"), 8)
    if country:
        country = country.upper()
    region = _truncate(request.headers.get("x-vercel-ip-country-region"), 32)
    asn_raw = _truncate(request.headers.get("x-vercel-ip-as-number"), 32)
    asn = None
    if asn_raw:
        asn = asn_raw.upper() if asn_raw.upper().startswith("AS") else f"AS{asn_raw}"
    return country, region, asn


_ALBUM_PATH_RE = re.compile(r"^/v1/albums/([^/]+)$")
_ALBUM_PRESSINGS_RE = re.compile(r"^/v1/albums/([^/]+)/pressings$")
_PRESSING_PATH_RE = re.compile(r"^/v1/pressings/([^/]+)$")
_ARTIST_PATH_RE = re.compile(r"^/v1/artists/([^/]+)$")
_ARTIST_ALBUMS_RE = re.compile(r"^/v1/artists/([^/]+)/albums$")
_LABEL_PATH_RE = re.compile(r"^/v1/labels/([^/]+)$")
_LABEL_PRESSINGS_RE = re.compile(r"^/v1/labels/([^/]+)/pressings$")
_CONTRIB_PATH_RE = re.compile(r"^/v1/contributions/([^/]+)$")

_KNOWN_STATIC_ROUTES = frozenset({
    "/v1/albums",
    "/v1/albums/match",
    "/v1/albums/discover",
    "/v1/albums/batch",
    "/v1/barcodes/batch",
    "/v1/pressings/batch",
    "/v1/artists",
    "/v1/labels",
    "/v1/identify",
    "/v1/search",
    "/v1/derived/rules",
    "/v1/contributions",
    "/v1/me",
    "/v1/health",
    "/mcp",
})


def normalize_route(request: Request) -> tuple[str, str]:
    """Return `(surface, normalized_route)` with bounded cardinality."""
    path = request.url.path or "/"
    if path == "/v1/health":
        return "health", "/v1/health"
    if path == "/v1/admin" or path.startswith("/v1/admin/"):
        route_obj = request.scope.get("route")
        tpl = getattr(route_obj, "path", None)
        return "admin", tpl if isinstance(tpl, str) else "/v1/admin"
    if path == "/mcp" or path.startswith("/mcp/"):
        return "mcp", "/mcp"

    route_obj = request.scope.get("route")
    tpl = getattr(route_obj, "path", None)
    if isinstance(tpl, str) and tpl.startswith("/v1/"):
        return "rest", tpl

    if path in _KNOWN_STATIC_ROUTES:
        return "rest", path
    if _ALBUM_PRESSINGS_RE.match(path):
        return "rest", "/v1/albums/{album_id}/pressings"
    if _ALBUM_PATH_RE.match(path):
        return "rest", "/v1/albums/{album_id}"
    if _PRESSING_PATH_RE.match(path):
        return "rest", "/v1/pressings/{release_id}"
    if _ARTIST_ALBUMS_RE.match(path):
        return "rest", "/v1/artists/{artist_id}/albums"
    if _ARTIST_PATH_RE.match(path):
        return "rest", "/v1/artists/{artist_id}"
    if _LABEL_PRESSINGS_RE.match(path):
        return "rest", "/v1/labels/{label_id}/pressings"
    if _LABEL_PATH_RE.match(path):
        return "rest", "/v1/labels/{label_id}"
    if _CONTRIB_PATH_RE.match(path):
        return "rest", "/v1/contributions/{sid}"
    if path.startswith("/v1/"):
        return "rest", "/v1/unknown"
    return "other", "/non-api"


def infer_query_mode(request: Request, route: str, mcp_tool: str | None) -> str | None:
    if route == "/mcp":
        return f"mcp:{mcp_tool}" if mcp_tool else "mcp:session"
    qp = request.query_params
    if route == "/v1/albums":
        if qp.get("spotify_id"):
            return "spotify_id"
        if qp.get("isrc"):
            return "isrc"
        if qp.get("barcode"):
            return "barcode"
        if qp.get("q"):
            return "text"
        return "missing_param"
    if route == "/v1/albums/discover":
        sort = qp.get("sort", "popular")
        return f"discover:{sort[:16]}"
    if route == "/v1/albums/match":
        return "batch_match"
    if route == "/v1/albums/batch":
        return "batch_albums"
    if route == "/v1/barcodes/batch":
        return "batch_barcodes"
    if route == "/v1/pressings/batch":
        return "batch_pressings"
    if route == "/v1/artists":
        return "artist_search" if qp.get("q") else "missing_param"
    if route == "/v1/artists/{artist_id}/albums":
        return f"artist_albums:{qp.get('sort', 'popular')[:16]}"
    if route == "/v1/labels":
        return "label_search" if qp.get("q") else "missing_param"
    if route == "/v1/labels/{label_id}/pressings":
        return f"label_pressings:{qp.get('sort', 'year_asc')[:16]}"
    if route == "/v1/search":
        parts = [k for k in ("barcode", "catno", "runout") if qp.get(k)]
        return "+".join(parts) if parts else "missing_param"
    if route == "/v1/albums/{album_id}":
        inc = qp.get("include", "")
        return "album+tracklist" if "tracklist" in inc.lower() else "album"
    return None


def classify_error_code(
    status_code: int,
    surface: str,
    route: str,
    explicit_code: str | None = None,
    detail: str | None = None,
) -> str | None:
    if explicit_code:
        return explicit_code
    if status_code < 400:
        return None
    if status_code == 400:
        return "bad_request"
    if status_code == 401:
        return "unauthorized"
    if status_code == 403:
        if surface == "admin" or route == "/v1/contributions":
            return "admin_denied"
        if surface == "mcp":
            return "mcp_origin_denied"
        return "forbidden"
    if status_code == 404:
        return "scanner_404" if surface == "other" or route == "/non-api" else "not_found"
    if status_code == 405:
        return "method_not_allowed"
    if status_code == 413:
        return "payload_too_large"
    if status_code == 422:
        return "validation_error"
    if status_code == 429:
        return "rate_limit"
    if status_code == 503:
        if route == "/v1/identify":
            return "identify_disabled"
        if detail and "database" in detail.lower():
            return "db_unavailable"
        return "service_unavailable"
    if status_code >= 500:
        return "unhandled_exception"
    return f"http_{status_code}"


@dataclass
class TelemetryEvent:
    ts: datetime
    surface: str
    method: str
    route: str
    query_mode: str | None
    mcp_tool: str | None
    status_code: int
    error_code: str | None
    error_detail: str | None
    mcp_error: bool
    upstash_fallback: bool
    duration_ms: int
    result_count: int | None
    caller_kind: str
    key_id: int | None
    caller_hash: str
    plan: str
    origin_host: str | None
    client_family: str
    user_agent_short: str | None
    country: str | None
    region: str | None
    asn: str | None
    record_key_usage: bool = False


def build_event(
    request: Request,
    *,
    client_ip: str,
    status_code: int,
    duration_ms: int,
    caller: Any | None = None,
    error_code: str | None = None,
    error_detail: str | None = None,
    upstash_fallback: bool = False,
    outcome: RequestOutcome | None = None,
    record_key_usage: bool = False,
) -> TelemetryEvent:
    surface, route = normalize_route(request)
    mcp_tool = outcome.mcp_tool if outcome else None
    mcp_error = outcome.mcp_error if outcome else False
    result_count = outcome.result_count if outcome else None
    merged_error_code = error_code or (outcome.error_code if outcome else None)
    merged_error_detail = _truncate(error_detail or (outcome.error_detail if outcome else None), 240)
    final_error_code = classify_error_code(status_code, surface, route, merged_error_code, merged_error_detail)

    if caller is not None and getattr(caller, "key_id", None) is not None:
        caller_kind = "key"
        key_id = int(caller.key_id)
        caller_hash = f"k{key_id}"
        plan = str(getattr(caller, "plan", "free"))
    else:
        caller_kind = "anonymous"
        key_id = None
        caller_hash = hash_caller_ip(client_ip)
        plan = "anonymous"

    origin_host = parse_origin_host(request)
    client_family, ua_short = classify_client(request, surface, origin_host)
    country, region, asn = parse_vercel_geo(request)

    return TelemetryEvent(
        ts=datetime.now(timezone.utc),
        surface=surface,
        method=request.method.upper(),
        route=route,
        query_mode=infer_query_mode(request, route, mcp_tool),
        mcp_tool=mcp_tool,
        status_code=int(status_code),
        error_code=final_error_code,
        error_detail=merged_error_detail,
        mcp_error=mcp_error,
        upstash_fallback=upstash_fallback,
        duration_ms=max(0, int(duration_ms)),
        result_count=result_count,
        caller_kind=caller_kind,
        key_id=key_id,
        caller_hash=caller_hash,
        plan=plan,
        origin_host=origin_host,
        client_family=client_family,
        user_agent_short=ua_short,
        country=country,
        region=region,
        asn=asn,
        record_key_usage=record_key_usage,
    )


def should_record(event: TelemetryEvent) -> bool:
    """Keep noise out of telemetry while never missing real traffic or security probes."""
    if event.method == "OPTIONS":
        return False
    # Do not let healthy admin dashboard polling pollute user API telemetry,
    # but ALWAYS record unauthorized admin probes (401/403) or admin 5xx.
    if event.surface == "admin":
        return event.status_code >= 400
    # Ignore routine 200 uptime pings on /v1/health; record any unhealthy status.
    if event.surface == "health":
        return event.status_code >= 400
    # Record all REST, MCP, and non-API scanner hits (404s, etc.).
    return True


def write_event(event: TelemetryEvent) -> None:
    """Persist one telemetry event + hourly rollup (+ API key daily usage) in one fail-open transaction."""
    if not should_record(event):
        return
    bucket = event.ts.replace(minute=0, second=0, microsecond=0)
    day = event.ts.date().isoformat()
    key_id_nonnull = event.key_id if event.key_id is not None else 0
    s2xx = 1 if 200 <= event.status_code < 300 else 0
    s4xx = 1 if 400 <= event.status_code < 500 else 0
    s401 = 1 if event.status_code == 401 else 0
    s422 = 1 if event.status_code == 422 else 0
    s429 = 1 if event.status_code == 429 else 0
    s5xx = 1 if event.status_code >= 500 else 0
    mcp_err = 1 if event.mcp_error else 0
    upstash_fb = 1 if event.upstash_fallback else 0
    zero_hit = 1 if (event.status_code == 200 and event.result_count == 0) else 0

    try:
        with db.connection() as conn, conn.transaction():
            conn.execute(f"set local statement_timeout = '{_WRITE_TIMEOUT_MS}ms'")
            conn.execute(
                """insert into ops.api_request_event (
                       ts, surface, method, route, query_mode, mcp_tool,
                       status_code, error_code, error_detail, upstash_fallback,
                       duration_ms, result_count, caller_kind, key_id, caller_hash,
                       plan, origin_host, client_family, user_agent_short,
                       country, region, asn
                   ) values (
                       %(ts)s, %(surface)s, %(method)s, %(route)s, %(query_mode)s, %(mcp_tool)s,
                       %(status_code)s, %(error_code)s, %(error_detail)s, %(upstash_fallback)s,
                       %(duration_ms)s, %(result_count)s, %(caller_kind)s, %(key_id)s, %(caller_hash)s,
                       %(plan)s, %(origin_host)s, %(client_family)s, %(user_agent_short)s,
                       %(country)s, %(region)s, %(asn)s
                   )""",
                {
                    "ts": event.ts,
                    "surface": event.surface,
                    "method": event.method,
                    "route": event.route,
                    "query_mode": event.query_mode,
                    "mcp_tool": event.mcp_tool,
                    "status_code": event.status_code,
                    "error_code": event.error_code,
                    "error_detail": event.error_detail,
                    "upstash_fallback": event.upstash_fallback,
                    "duration_ms": event.duration_ms,
                    "result_count": event.result_count,
                    "caller_kind": event.caller_kind,
                    "key_id": event.key_id,
                    "caller_hash": event.caller_hash,
                    "plan": event.plan,
                    "origin_host": event.origin_host,
                    "client_family": event.client_family,
                    "user_agent_short": event.user_agent_short,
                    "country": event.country,
                    "region": event.region,
                    "asn": event.asn,
                },
            )
            conn.execute(
                """insert into ops.api_rollup_hourly (
                       bucket, surface, route, caller_kind, key_id,
                       requests, status_2xx, status_4xx, status_401, status_422, status_429,
                       status_5xx, mcp_errors, upstash_fallbacks, zero_hits,
                       total_duration_ms, max_duration_ms
                   ) values (
                       %(bucket)s, %(surface)s, %(route)s, %(caller_kind)s, %(key_id)s,
                       1, %(s2xx)s, %(s4xx)s, %(s401)s, %(s422)s, %(s429)s,
                       %(s5xx)s, %(mcp_err)s, %(upstash_fb)s, %(zero_hit)s,
                       %(dur)s, %(dur)s
                   )
                   on conflict (bucket, surface, route, caller_kind, key_id) do update
                      set requests          = ops.api_rollup_hourly.requests + 1,
                          status_2xx        = ops.api_rollup_hourly.status_2xx + excluded.status_2xx,
                          status_4xx        = ops.api_rollup_hourly.status_4xx + excluded.status_4xx,
                          status_401        = ops.api_rollup_hourly.status_401 + excluded.status_401,
                          status_422        = ops.api_rollup_hourly.status_422 + excluded.status_422,
                          status_429        = ops.api_rollup_hourly.status_429 + excluded.status_429,
                          status_5xx        = ops.api_rollup_hourly.status_5xx + excluded.status_5xx,
                          mcp_errors        = ops.api_rollup_hourly.mcp_errors + excluded.mcp_errors,
                          upstash_fallbacks = ops.api_rollup_hourly.upstash_fallbacks + excluded.upstash_fallbacks,
                          zero_hits         = ops.api_rollup_hourly.zero_hits + excluded.zero_hits,
                          total_duration_ms = ops.api_rollup_hourly.total_duration_ms + excluded.total_duration_ms,
                          max_duration_ms   = greatest(ops.api_rollup_hourly.max_duration_ms, excluded.max_duration_ms)""",
                {
                    "bucket": bucket,
                    "surface": event.surface,
                    "route": event.route,
                    "caller_kind": event.caller_kind,
                    "key_id": key_id_nonnull,
                    "s2xx": s2xx,
                    "s4xx": s4xx,
                    "s401": s401,
                    "s422": s422,
                    "s429": s429,
                    "s5xx": s5xx,
                    "mcp_err": mcp_err,
                    "upstash_fb": upstash_fb,
                    "zero_hit": zero_hit,
                    "dur": event.duration_ms,
                },
            )
            # Serverless-safe replacement for keys.py background daemon thread flushing:
            if event.record_key_usage and event.key_id is not None:
                is_limited = 1 if event.status_code == 429 else 0
                is_allowed = 0 if is_limited else 1
                conn.execute(
                    """insert into account.api_usage (key_id, day, requests, limited)
                       values (%s, %s, %s, %s)
                       on conflict (key_id, day) do update
                          set requests = account.api_usage.requests + excluded.requests,
                              limited  = account.api_usage.limited + excluded.limited""",
                    (event.key_id, day, is_allowed, is_limited),
                )
                conn.execute(
                    """update account.api_key
                          set last_used_at = now()
                        where id = %s
                          and (last_used_at is null or last_used_at < now() - interval '1 minute')""",
                    (event.key_id,),
                )
    except Exception as exc:
        # Fail-open: never surface telemetry errors to API callers.
        print(f"telemetry write failed: {exc!r}", flush=True)


def prune_old_events(days: int = RETENTION_DAYS) -> int:
    """Delete raw request events older than `days` (hourly rollups are kept indefinitely)."""
    days = max(1, min(365, int(days)))
    with db.connection() as conn, conn.transaction():
        deleted = conn.execute(
            "delete from ops.api_request_event where ts < now() - make_interval(days => %s)",
            (days,),
        ).rowcount
    return int(deleted or 0)
