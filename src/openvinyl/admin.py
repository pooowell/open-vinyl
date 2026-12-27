"""Private token-gated admin API for Open Vinyl telemetry and API key management.

All routes live under `/v1/admin/*` with `include_in_schema=False` so they never appear
in the public OpenAPI specification or documentation. Every endpoint fails closed unless
`OPENVINYL_ADMIN_TOKEN` is configured and matched via constant-time comparison, with
per-IP brute-force throttling on failed attempts.
"""

from __future__ import annotations

import os
import secrets
import threading
import time
from datetime import datetime, timezone
from typing import Any, Literal

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from psycopg.rows import dict_row
from pydantic import BaseModel, Field

from openvinyl import db, keys, telemetry

router = APIRouter(prefix="/v1/admin", include_in_schema=False, tags=["Admin"])

_AUTH_WINDOW_SECONDS = 900  # 15 minutes
_AUTH_MAX_FAILS = 10
_auth_lock = threading.Lock()
_auth_fails: dict[str, list[float]] = {}

VALID_WINDOWS = {
    "1h": (1, "minute"),
    "24h": (24, "hour"),
    "7d": (24 * 7, "hour"),
    "30d": (24 * 30, "day"),
}


def _client_ip(request: Request) -> str:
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


def _check_admin_bruteforce(ip: str) -> None:
    now = time.monotonic()
    with _auth_lock:
        recent = [t for t in _auth_fails.get(ip, []) if now - t < _AUTH_WINDOW_SECONDS]
        if recent:
            _auth_fails[ip] = recent
        elif ip in _auth_fails:
            del _auth_fails[ip]
        if len(recent) >= _AUTH_MAX_FAILS:
            raise HTTPException(
                429,
                "Too many failed admin authentication attempts. Try again later.",
                headers={"Retry-After": str(_AUTH_WINDOW_SECONDS)},
            )


def _record_admin_fail(ip: str) -> None:
    now = time.monotonic()
    with _auth_lock:
        recent = [t for t in _auth_fails.get(ip, []) if now - t < _AUTH_WINDOW_SECONDS]
        recent.append(now)
        _auth_fails[ip] = recent[-_AUTH_MAX_FAILS:]
        if len(_auth_fails) > 2000:
            oldest = sorted(_auth_fails, key=lambda k: _auth_fails[k][-1])
            for k in oldest[: len(_auth_fails) - 1000]:
                del _auth_fails[k]


def reset_auth_bruteforce() -> None:
    """Clear in-memory failed-auth state (used by unit tests)."""
    with _auth_lock:
        _auth_fails.clear()


def require_admin(request: Request, response: Response) -> None:
    """Fail-closed constant-time admin token guard."""
    response.headers["Cache-Control"] = "private, no-store"
    ip = _client_ip(request)
    _check_admin_bruteforce(ip)

    expected = os.environ.get("OPENVINYL_ADMIN_TOKEN", "").strip()
    provided = request.headers.get("x-admin-token", "")
    if not expected or not secrets.compare_digest(provided, expected):
        _record_admin_fail(ip)
        telemetry.record_error("admin_denied", "missing or invalid X-Admin-Token")
        raise HTTPException(403, "Admin endpoint requires a valid X-Admin-Token.")


def _conn():
    return db.connection(row_factory=dict_row)


def _window_hours(window: str) -> int:
    if window not in VALID_WINDOWS:
        raise HTTPException(422, f"invalid window {window!r}; expected one of {', '.join(VALID_WINDOWS)}")
    return VALID_WINDOWS[window][0]


def _severity(status_code: int, error_code: str | None) -> str:
    if status_code >= 500 or error_code in ("db_unavailable", "unhandled_exception", "upstash_fallback"):
        return "critical"
    if status_code in (401, 403, 429) or error_code in ("admin_denied", "mcp_origin_denied", "rate_limit_day", "rate_limit_minute"):
        return "warning"
    return "info"


def _invalidate_key_cache() -> None:
    """Immediately drop cached API keys from the process rate limiter after admin mutations."""
    try:
        from openvinyl import api

        with api.limiter._lock:
            api.limiter._keys.clear()
    except Exception:
        pass


# --------------------------------------------------------------------------- read endpoints


@router.get("/overview", dependencies=[Depends(require_admin)])
def admin_overview(window: str = Query("24h")) -> dict[str, Any]:
    hours = _window_hours(window)
    with _conn() as conn:
        # KPIs from ops.api_request_event for exact latency percentiles + distinct callers within 30d.
        kpi = conn.execute(
            """select count(*)::bigint as total_requests,
                      count(*) filter (where surface = 'rest')::bigint as rest_requests,
                      count(*) filter (where surface = 'mcp')::bigint as mcp_requests,
                      count(*) filter (where status_code between 200 and 299)::bigint as status_2xx,
                      count(*) filter (where status_code between 400 and 499)::bigint as status_4xx,
                      count(*) filter (where status_code = 429)::bigint as status_429,
                      count(*) filter (where status_code >= 500)::bigint as status_5xx,
                      count(*) filter (where error_code = 'mcp_tool_error')::bigint as mcp_errors,
                      count(*) filter (where upstash_fallback)::bigint as upstash_fallbacks,
                      count(*) filter (where status_code = 503 and error_code = 'db_unavailable')::bigint as db_503,
                      count(*) filter (where status_code = 200 and result_count = 0)::bigint as zero_hits,
                      count(*) filter (where status_code = 200 and result_count is not null)::bigint as lookup_total,
                      coalesce(percentile_cont(0.50) within group (order by duration_ms), 0)::int as p50_ms,
                      coalesce(percentile_cont(0.95) within group (order by duration_ms), 0)::int as p95_ms,
                      coalesce(max(duration_ms), 0)::int as max_ms,
                      count(distinct key_id) filter (where key_id is not null)::bigint as active_keys,
                      count(distinct caller_hash) filter (where caller_kind = 'anonymous')::bigint as active_anonymous
                 from ops.api_request_event
                where ts >= now() - make_interval(hours => %s)
                  and surface in ('rest', 'mcp', 'other')""",
            (hours,),
        ).fetchone()

        total_keys_row = conn.execute(
            """select count(*) filter (where k.revoked_at is null and d.disabled_at is null)::bigint as active_total,
                      count(*)::bigint as all_total,
                      count(distinct d.id)::bigint as developers_total
                 from account.api_key k
                 join account.developer d on d.id = k.developer_id"""
        ).fetchone()

        if window == "1h":
            series = conn.execute(
                """select date_trunc('minute', ts) - mod(extract(minute from ts)::int, 5) * interval '1 minute' as ts,
                          count(*)::bigint as requests,
                          count(*) filter (where status_code between 400 and 499 and status_code <> 429)::bigint as status_4xx,
                          count(*) filter (where status_code = 429)::bigint as status_429,
                          count(*) filter (where status_code >= 500)::bigint as status_5xx,
                          count(*) filter (where error_code = 'mcp_tool_error')::bigint as mcp_errors
                     from ops.api_request_event
                    where ts >= now() - interval '1 hour'
                      and surface in ('rest', 'mcp', 'other')
                    group by 1
                    order by 1"""
            ).fetchall()
        elif window == "30d":
            series = conn.execute(
                """select date_trunc('day', bucket) as ts,
                          sum(requests)::bigint as requests,
                          sum(status_4xx - status_429)::bigint as status_4xx,
                          sum(status_429)::bigint as status_429,
                          sum(status_5xx)::bigint as status_5xx,
                          sum(mcp_errors)::bigint as mcp_errors
                     from ops.api_rollup_hourly
                    where bucket >= now() - interval '30 days'
                      and surface in ('rest', 'mcp', 'other')
                    group by 1
                    order by 1"""
            ).fetchall()
        else:
            series = conn.execute(
                """select bucket as ts,
                          sum(requests)::bigint as requests,
                          sum(status_4xx - status_429)::bigint as status_4xx,
                          sum(status_429)::bigint as status_429,
                          sum(status_5xx)::bigint as status_5xx,
                          sum(mcp_errors)::bigint as mcp_errors
                     from ops.api_rollup_hourly
                    where bucket >= now() - make_interval(hours => %s)
                      and surface in ('rest', 'mcp', 'other')
                    group by 1
                    order by 1""",
                (hours,),
            ).fetchall()

        top_errors = conn.execute(
            """select status_code, coalesce(error_code, 'unknown') as error_code, route,
                      count(*)::bigint as count,
                      count(distinct caller_hash)::bigint as callers,
                      max(ts) as last_seen
                 from ops.api_request_event
                where ts >= now() - make_interval(hours => %s)
                  and (status_code >= 400 or error_code = 'mcp_tool_error' or upstash_fallback)
                group by 1, 2, 3
                order by count desc, last_seen desc
                limit 6""",
            (hours,),
        ).fetchall()

        runs = conn.execute(
            """select distinct on (source, entity) source, entity, dump_date, status, finished_at
                 from ops.ingest_run
                order by source, entity, id desc"""
        ).fetchall()

    total = int(kpi["total_requests"] or 0)
    err_total = int(kpi["status_4xx"] or 0) + int(kpi["status_5xx"] or 0) + int(kpi["mcp_errors"] or 0)
    lookup_total = int(kpi["lookup_total"] or 0)
    zero_hits = int(kpi["zero_hits"] or 0)

    latest_finish: datetime | None = None
    for r in runs:
        fa = r.get("finished_at")
        if fa and (latest_finish is None or fa > latest_finish):
            latest_finish = fa
    catalog_age_days = (
        max(0, int((datetime.now(timezone.utc) - latest_finish).total_seconds() // 86400))
        if latest_finish
        else None
    )

    return {
        "window": window,
        "generated_at": datetime.now(timezone.utc),
        "kpis": {
            "total_requests": total,
            "rest_requests": int(kpi["rest_requests"] or 0),
            "mcp_requests": int(kpi["mcp_requests"] or 0),
            "status_2xx": int(kpi["status_2xx"] or 0),
            "status_4xx": int(kpi["status_4xx"] or 0),
            "status_429": int(kpi["status_429"] or 0),
            "status_5xx": int(kpi["status_5xx"] or 0),
            "mcp_errors": int(kpi["mcp_errors"] or 0),
            "upstash_fallbacks": int(kpi["upstash_fallbacks"] or 0),
            "db_503": int(kpi["db_503"] or 0),
            "zero_hits": zero_hits,
            "error_rate_pct": round((err_total / total) * 100, 2) if total else 0.0,
            "error_5xx_pct": round((int(kpi["status_5xx"] or 0) / total) * 100, 2) if total else 0.0,
            "miss_rate_pct": round((zero_hits / lookup_total) * 100, 1) if lookup_total else 0.0,
            "p50_ms": int(kpi["p50_ms"] or 0),
            "p95_ms": int(kpi["p95_ms"] or 0),
            "max_ms": int(kpi["max_ms"] or 0),
            "active_keys": int(kpi["active_keys"] or 0),
            "active_anonymous": int(kpi["active_anonymous"] or 0),
            "total_active_keys": int(total_keys_row["active_total"] or 0),
            "total_developers": int(total_keys_row["developers_total"] or 0),
        },
        "series": series,
        "top_errors": [
            {**e, "severity": _severity(int(e["status_code"]), e["error_code"])}
            for e in top_errors
        ],
        "health": {
            "catalog_age_days": catalog_age_days,
            "catalog_stale": catalog_age_days is not None and catalog_age_days > 35,
            "db_503_in_window": int(kpi["db_503"] or 0),
            "upstash_fallbacks_in_window": int(kpi["upstash_fallbacks"] or 0),
            "sources": runs,
        },
    }


@router.get("/routes", dependencies=[Depends(require_admin)])
def admin_routes(window: str = Query("24h")) -> dict[str, Any]:
    hours = _window_hours(window)
    with _conn() as conn:
        routes = conn.execute(
            """select surface, route, coalesce(query_mode, '') as query_mode,
                      count(*)::bigint as requests,
                      count(*) filter (where status_code between 200 and 299)::bigint as status_2xx,
                      count(*) filter (where status_code between 400 and 499 and status_code <> 429)::bigint as status_4xx,
                      count(*) filter (where status_code = 429)::bigint as status_429,
                      count(*) filter (where status_code >= 500)::bigint as status_5xx,
                      count(*) filter (where error_code = 'mcp_tool_error')::bigint as mcp_errors,
                      count(*) filter (where status_code = 200 and result_count = 0)::bigint as zero_hits,
                      count(*) filter (where status_code = 200 and result_count is not null)::bigint as lookup_total,
                      coalesce(percentile_cont(0.50) within group (order by duration_ms), 0)::int as p50_ms,
                      coalesce(percentile_cont(0.95) within group (order by duration_ms), 0)::int as p95_ms,
                      coalesce(max(duration_ms), 0)::int as max_ms
                 from ops.api_request_event
                where ts >= now() - make_interval(hours => %s)
                  and surface in ('rest', 'mcp', 'other')
                group by 1, 2, 3
                order by requests desc
                limit 40""",
            (hours,),
        ).fetchall()

        origins = conn.execute(
            """select coalesce(e.origin_host, '(direct / server)') as origin_host,
                      count(*)::bigint as requests,
                      count(*) filter (where e.status_code >= 400)::bigint as errors,
                      count(*) filter (where e.status_code = 429)::bigint as limited,
                      count(distinct e.caller_hash)::bigint as callers,
                      l.label as label
                 from ops.api_request_event e
                 left join ops.caller_label l
                   on l.match_type = 'origin_host' and l.match_value = e.origin_host
                where e.ts >= now() - make_interval(hours => %s)
                  and e.surface in ('rest', 'mcp')
                group by 1, l.label
                order by requests desc
                limit 20""",
            (hours,),
        ).fetchall()

        clients = conn.execute(
            """select coalesce(client_family, 'other') as client_family,
                      count(*)::bigint as requests,
                      count(*) filter (where status_code >= 400)::bigint as errors,
                      count(distinct caller_hash)::bigint as callers
                 from ops.api_request_event
                where ts >= now() - make_interval(hours => %s)
                  and surface in ('rest', 'mcp')
                group by 1
                order by requests desc
                limit 15""",
            (hours,),
        ).fetchall()

        countries = conn.execute(
            """select coalesce(country, 'UNK') as country,
                      count(*)::bigint as requests,
                      count(*) filter (where status_code = 429)::bigint as limited,
                      count(distinct caller_hash)::bigint as callers
                 from ops.api_request_event
                where ts >= now() - make_interval(hours => %s)
                  and surface in ('rest', 'mcp')
                group by 1
                order by requests desc
                limit 20""",
            (hours,),
        ).fetchall()

        asns = conn.execute(
            """select coalesce(e.asn, 'unknown') as asn,
                      count(*)::bigint as requests,
                      count(*) filter (where e.status_code = 429)::bigint as limited,
                      count(*) filter (where e.status_code >= 400)::bigint as errors,
                      count(distinct e.caller_hash)::bigint as callers,
                      l.label as label
                 from ops.api_request_event e
                 left join ops.caller_label l
                   on l.match_type = 'asn' and l.match_value = e.asn
                where e.ts >= now() - make_interval(hours => %s)
                  and e.surface in ('rest', 'mcp')
                group by 1, l.label
                order by requests desc
                limit 20""",
            (hours,),
        ).fetchall()

    total_reqs = sum(int(r["requests"]) for r in routes) or 1
    enriched_routes = []
    for r in routes:
        lt = int(r["lookup_total"] or 0)
        zh = int(r["zero_hits"] or 0)
        enriched_routes.append({
            **r,
            "share_pct": round((int(r["requests"]) / total_reqs) * 100, 1),
            "miss_rate_pct": round((zh / lt) * 100, 1) if lt else None,
        })

    return {
        "window": window,
        "routes": enriched_routes,
        "origins": origins,
        "clients": clients,
        "countries": countries,
        "asns": asns,
    }


@router.get("/callers", dependencies=[Depends(require_admin)])
def admin_callers(
    window: str = Query("24h"),
    q: str | None = Query(None, max_length=120),
) -> dict[str, Any]:
    hours = _window_hours(window)
    search = f"%{q.strip().lower()}%" if q and q.strip() else None

    with _conn() as conn:
        api_keys = conn.execute(
            """with win as (
                   select key_id,
                          sum(requests)::bigint as window_requests,
                          sum(status_429)::bigint as window_limited,
                          sum(status_4xx + status_5xx + mcp_errors)::bigint as window_errors
                     from ops.api_rollup_hourly
                    where bucket >= now() - make_interval(hours => %s)
                      and key_id > 0
                    group by key_id
               ),
               u30 as (
                   select key_id,
                          sum(requests)::bigint as requests_30d,
                          sum(limited)::bigint as limited_30d
                     from account.api_usage
                    where day > current_date - 30
                    group by key_id
               ),
               top_r as (
                   select distinct on (key_id) key_id, route
                     from (
                       select key_id, route, sum(requests) as n
                         from ops.api_rollup_hourly
                        where bucket >= now() - make_interval(hours => %s)
                          and key_id > 0
                        group by key_id, route
                     ) s
                    order by key_id, n desc
               )
               select k.id as key_id, k.name as key_name, k.prefix, k.created_at, k.last_used_at, k.revoked_at,
                      d.id as developer_id, d.email, d.name as developer_name, d.plan, d.disabled_at,
                      p.per_minute, p.per_day,
                      coalesce(win.window_requests, 0)::bigint as window_requests,
                      coalesce(win.window_limited, 0)::bigint as window_limited,
                      coalesce(win.window_errors, 0)::bigint as window_errors,
                      coalesce(u30.requests_30d, 0)::bigint as requests_30d,
                      coalesce(u30.limited_30d, 0)::bigint as limited_30d,
                      top_r.route as top_route
                 from account.api_key k
                 join account.developer d on d.id = k.developer_id
                 join account.plan p on p.name = d.plan
                 left join win on win.key_id = k.id
                 left join u30 on u30.key_id = k.id
                 left join top_r on top_r.key_id = k.id
                where (%s::text is null
                       or lower(d.email) like %s
                       or lower(coalesce(d.name, '')) like %s
                       or lower(k.name) like %s
                       or lower(k.prefix) like %s)
                order by (k.revoked_at is not null or d.disabled_at is not null),
                         coalesce(win.window_requests, 0) desc,
                         k.last_used_at desc nulls last,
                         k.created_at desc""",
            (hours, hours, search, search, search, search, search),
        ).fetchall()

        anonymous = conn.execute(
            """with agg as (
                   select caller_hash,
                          count(*)::bigint as requests,
                          count(*) filter (where error_code = 'rate_limit_minute')::bigint as limited_minute,
                          count(*) filter (where error_code = 'rate_limit_day')::bigint as limited_day,
                          count(*) filter (where status_code = 429)::bigint as status_429,
                          count(*) filter (where status_code between 400 and 499 and status_code <> 429)::bigint as status_4xx,
                          count(*) filter (where status_code >= 500)::bigint as status_5xx,
                          round(avg(duration_ms))::int as avg_ms,
                          max(ts) as last_seen,
                          (array_agg(country order by ts desc) filter (where country is not null))[1] as country,
                          (array_agg(region order by ts desc) filter (where region is not null))[1] as region,
                          (array_agg(asn order by ts desc) filter (where asn is not null))[1] as asn,
                          (array_agg(client_family order by ts desc) filter (where client_family is not null))[1] as client_family,
                          (array_agg(origin_host order by ts desc) filter (where origin_host is not null))[1] as origin_host,
                          (array_agg(user_agent_short order by ts desc) filter (where user_agent_short is not null))[1] as user_agent_short
                     from ops.api_request_event
                    where ts >= now() - make_interval(hours => %s)
                      and caller_kind = 'anonymous'
                      and surface in ('rest', 'mcp', 'other')
                    group by caller_hash
               ),
               top_route as (
                   select distinct on (caller_hash) caller_hash, route
                     from (
                       select caller_hash, route, count(*) as n
                         from ops.api_request_event
                        where ts >= now() - make_interval(hours => %s)
                          and caller_kind = 'anonymous'
                        group by caller_hash, route
                     ) r
                    order by caller_hash, n desc
               )
               select a.*, tr.route as top_route,
                      coalesce(lh.label, lo.label, la.label) as label,
                      coalesce(lh.notes, lo.notes, la.notes) as label_notes,
                      case
                        when lh.label is not null then 'caller_hash'
                        when lo.label is not null then 'origin_host'
                        when la.label is not null then 'asn'
                        else null
                      end as label_source
                 from agg a
                 left join top_route tr on tr.caller_hash = a.caller_hash
                 left join ops.caller_label lh on lh.match_type = 'caller_hash' and lh.match_value = a.caller_hash
                 left join ops.caller_label lo on lo.match_type = 'origin_host' and lo.match_value = a.origin_host
                 left join ops.caller_label la on la.match_type = 'asn' and la.match_value = a.asn
                where (%s::text is null
                       or lower(a.caller_hash) like %s
                       or lower(coalesce(a.origin_host, '')) like %s
                       or lower(coalesce(a.asn, '')) like %s
                       or lower(coalesce(a.client_family, '')) like %s
                       or lower(coalesce(lh.label, lo.label, la.label, '')) like %s)
                order by a.requests desc, a.last_seen desc
                limit 50""",
            (hours, hours, search, search, search, search, search, search),
        ).fetchall()

        plans = conn.execute(
            "select name, per_minute, per_day, description from account.plan order by per_minute"
        ).fetchall()

        labels = conn.execute(
            "select match_type, match_value, label, notes, updated_at from ops.caller_label order by updated_at desc limit 100"
        ).fetchall()

    return {
        "window": window,
        "keys": api_keys,
        "anonymous": anonymous,
        "plans": plans,
        "labels": labels,
    }


@router.get("/errors", dependencies=[Depends(require_admin)])
def admin_errors(window: str = Query("24h")) -> dict[str, Any]:
    hours = _window_hours(window)
    with _conn() as conn:
        summary = conn.execute(
            """select count(*) filter (where status_code = 400)::bigint as err_400,
                      count(*) filter (where status_code = 401)::bigint as err_401,
                      count(*) filter (where status_code = 403)::bigint as err_403,
                      count(*) filter (where status_code = 404 and error_code <> 'scanner_404')::bigint as err_404_api,
                      count(*) filter (where status_code = 404 and error_code = 'scanner_404')::bigint as err_404_scanner,
                      count(*) filter (where status_code = 413)::bigint as err_413,
                      count(*) filter (where status_code = 422)::bigint as err_422,
                      count(*) filter (where status_code = 429 and error_code = 'rate_limit_minute')::bigint as err_429_minute,
                      count(*) filter (where status_code = 429 and error_code = 'rate_limit_day')::bigint as err_429_day,
                      count(*) filter (where status_code = 429 and coalesce(error_code, '') not in ('rate_limit_minute', 'rate_limit_day'))::bigint as err_429_other,
                      count(*) filter (where status_code = 500)::bigint as err_500,
                      count(*) filter (where status_code = 503 and error_code = 'db_unavailable')::bigint as err_503_db,
                      count(*) filter (where status_code = 503 and error_code = 'identify_disabled')::bigint as err_503_identify,
                      count(*) filter (where error_code = 'mcp_tool_error')::bigint as mcp_tool_errors,
                      count(*) filter (where upstash_fallback)::bigint as upstash_fallbacks
                 from ops.api_request_event
                where ts >= now() - make_interval(hours => %s)""",
            (hours,),
        ).fetchone()

        matrix = conn.execute(
            """select status_code,
                      coalesce(error_code, 'unknown') as error_code,
                      surface,
                      route,
                      coalesce(query_mode, '') as query_mode,
                      count(*)::bigint as count,
                      count(distinct caller_hash)::bigint as unique_callers,
                      max(ts) as last_seen,
                      (array_agg(error_detail order by ts desc) filter (where error_detail is not null))[1] as sample_detail
                 from ops.api_request_event
                where ts >= now() - make_interval(hours => %s)
                  and (status_code >= 400 or error_code = 'mcp_tool_error' or upstash_fallback)
                group by 1, 2, 3, 4, 5
                order by (status_code >= 500) desc, count desc, last_seen desc
                limit 60""",
            (hours,),
        ).fetchall()

    return {
        "window": window,
        "summary": summary,
        "matrix": [
            {**row, "severity": _severity(int(row["status_code"]), row["error_code"])}
            for row in matrix
        ],
    }


@router.get("/requests", dependencies=[Depends(require_admin)])
def admin_requests(
    window: str = Query("24h"),
    limit: int = Query(100, ge=1, le=200),
    status_filter: Literal["all", "errors", "4xx", "429", "5xx", "slow", "mcp"] = Query("all", alias="filter"),
    route: str | None = Query(None, max_length=120),
    caller: str | None = Query(None, max_length=120),
    country: str | None = Query(None, max_length=8),
    asn: str | None = Query(None, max_length=32),
    slow_ms: int = Query(500, ge=50, le=60000),
) -> dict[str, Any]:
    hours = _window_hours(window)
    where = ["e.ts >= now() - make_interval(hours => %(hours)s)"]
    params: dict[str, Any] = {"hours": hours, "limit": limit}

    if status_filter == "errors":
        where.append("(e.status_code >= 400 or e.error_code = 'mcp_tool_error' or e.upstash_fallback)")
    elif status_filter == "4xx":
        where.append("e.status_code between 400 and 499")
    elif status_filter == "429":
        where.append("e.status_code = 429")
    elif status_filter == "5xx":
        where.append("e.status_code >= 500")
    elif status_filter == "slow":
        where.append("e.duration_ms >= %(slow_ms)s")
        params["slow_ms"] = slow_ms
    elif status_filter == "mcp":
        where.append("e.surface = 'mcp'")

    if route and route.strip():
        where.append("e.route = %(route)s")
        params["route"] = route.strip()
    if caller and caller.strip():
        where.append("(e.caller_hash ilike %(caller)s or k.prefix ilike %(caller)s or d.email ilike %(caller)s)")
        params["caller"] = f"%{caller.strip()}%"
    if country and country.strip():
        where.append("e.country = %(country)s")
        params["country"] = country.strip().upper()
    if asn and asn.strip():
        a = asn.strip().upper()
        params["asn"] = a if a.startswith("AS") else f"AS{a}"
        where.append("e.asn = %(asn)s")

    filt = " and ".join(where)
    with _conn() as conn:
        rows = conn.execute(
            f"""select e.id, e.ts, e.surface, e.method, e.route, e.query_mode, e.mcp_tool,
                       e.status_code, e.error_code, e.error_detail, e.upstash_fallback,
                       e.duration_ms, e.result_count, e.caller_kind, e.key_id, e.caller_hash,
                       e.plan, e.origin_host, e.client_family, e.user_agent_short,
                       e.country, e.region, e.asn,
                       k.prefix as key_prefix, k.name as key_name, d.email as developer_email,
                       coalesce(lh.label, lo.label, la.label) as caller_label
                  from ops.api_request_event e
                  left join account.api_key k on k.id = e.key_id
                  left join account.developer d on d.id = k.developer_id
                  left join ops.caller_label lh on lh.match_type = 'caller_hash' and lh.match_value = e.caller_hash
                  left join ops.caller_label lo on lo.match_type = 'origin_host' and lo.match_value = e.origin_host
                  left join ops.caller_label la on la.match_type = 'asn' and la.match_value = e.asn
                 where {filt}
                 order by e.ts desc
                 limit %(limit)s""",
            params,
        ).fetchall()

    return {"window": window, "count": len(rows), "events": rows}


# --------------------------------------------------------------------------- write / ops endpoints


class CreateKeyBody(BaseModel):
    email: str = Field(..., min_length=3, max_length=200)
    developer_name: str | None = Field(None, max_length=120)
    key_name: str = Field(..., min_length=1, max_length=120)
    plan: str = Field("free", min_length=1, max_length=40)


@router.post("/keys", status_code=201, dependencies=[Depends(require_admin)])
def admin_create_key(body: CreateKeyBody) -> dict[str, Any]:
    email = body.email.strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(422, "invalid email address")
    plan = body.plan.strip().lower()
    key_name = body.key_name.strip()
    dev_name = body.developer_name.strip() if body.developer_name else None

    with _conn() as conn:
        if not conn.execute("select 1 from account.plan where name = %s", (plan,)).fetchone():
            raise HTTPException(422, f"unknown plan {plan!r}")
        dev = conn.execute(
            """insert into account.developer (email, name, plan)
               values (%s, %s, %s)
               on conflict (email) do update
                  set plan = excluded.plan,
                      name = coalesce(excluded.name, account.developer.name),
                      disabled_at = null
               returning id, email, name, plan""",
            (email, dev_name, plan),
        ).fetchone()
        for _ in range(5):
            raw_key = keys.new_key()
            try:
                created = conn.execute(
                    """insert into account.api_key (developer_id, name, prefix, key_hash)
                       values (%s, %s, %s, %s)
                       returning id, name, prefix, created_at""",
                    (dev["id"], key_name, raw_key[:16], keys.hash_key(raw_key)),
                ).fetchone()
                conn.commit()
                _invalidate_key_cache()
                return {
                    "key_id": created["id"],
                    "key": raw_key,
                    "prefix": created["prefix"],
                    "key_name": created["name"],
                    "created_at": created["created_at"],
                    "developer": dev,
                }
            except psycopg.errors.UniqueViolation:
                conn.rollback()
    raise HTTPException(500, "failed to generate a unique API key prefix")


@router.post("/keys/{key_id}/revoke", dependencies=[Depends(require_admin)])
def admin_revoke_key(key_id: int) -> dict[str, Any]:
    with _conn() as conn:
        row = conn.execute(
            """update account.api_key
                  set revoked_at = coalesce(revoked_at, now())
                where id = %s
            returning id, prefix, revoked_at""",
            (key_id,),
        ).fetchone()
        conn.commit()
    if not row:
        raise HTTPException(404, f"no API key {key_id}")
    _invalidate_key_cache()
    return {"revoked": True, **row}


class UpdateDeveloperBody(BaseModel):
    plan: str | None = Field(None, min_length=1, max_length=40)
    disabled: bool | None = None
    name: str | None = Field(None, max_length=120)


@router.patch("/developers/{developer_id}", dependencies=[Depends(require_admin)])
def admin_update_developer(developer_id: int, body: UpdateDeveloperBody) -> dict[str, Any]:
    updates: list[str] = []
    params: dict[str, Any] = {"id": developer_id}

    with _conn() as conn:
        if body.plan is not None:
            plan = body.plan.strip().lower()
            if not conn.execute("select 1 from account.plan where name = %s", (plan,)).fetchone():
                raise HTTPException(422, f"unknown plan {plan!r}")
            updates.append("plan = %(plan)s")
            params["plan"] = plan
        if body.disabled is not None:
            updates.append("disabled_at = now()" if body.disabled else "disabled_at = null")
        if body.name is not None:
            updates.append("name = %(name)s")
            params["name"] = body.name.strip() or None

        if not updates:
            raise HTTPException(422, "give at least one field to update (plan, disabled, name)")

        row = conn.execute(
            f"""update account.developer
                   set {", ".join(updates)}
                 where id = %(id)s
             returning id, email, name, plan, disabled_at""",
            params,
        ).fetchone()
        conn.commit()
    if not row:
        raise HTTPException(404, f"no developer {developer_id}")
    _invalidate_key_cache()
    return {"developer": row}


class CallerLabelBody(BaseModel):
    match_type: Literal["caller_hash", "origin_host", "asn", "ua_prefix"]
    match_value: str = Field(..., min_length=1, max_length=160)
    label: str = Field(..., min_length=1, max_length=80)
    notes: str | None = Field(None, max_length=400)


@router.put("/labels", dependencies=[Depends(require_admin)])
def admin_upsert_label(body: CallerLabelBody) -> dict[str, Any]:
    mv = body.match_value.strip()
    if body.match_type == "asn" and not mv.upper().startswith("AS"):
        mv = f"AS{mv.upper()}"
    elif body.match_type == "origin_host":
        mv = mv.lower()
    with _conn() as conn:
        row = conn.execute(
            """insert into ops.caller_label (match_type, match_value, label, notes)
               values (%s, %s, %s, %s)
               on conflict (match_type, match_value) do update
                  set label = excluded.label,
                      notes = excluded.notes,
                      updated_at = now()
               returning match_type, match_value, label, notes, updated_at""",
            (body.match_type, mv, body.label.strip(), body.notes.strip() if body.notes else None),
        ).fetchone()
        conn.commit()
    return {"label": row}


@router.delete("/labels", dependencies=[Depends(require_admin)])
def admin_delete_label(
    match_type: Literal["caller_hash", "origin_host", "asn", "ua_prefix"] = Query(...),
    match_value: str = Query(..., min_length=1, max_length=160),
) -> dict[str, Any]:
    with _conn() as conn:
        n = conn.execute(
            "delete from ops.caller_label where match_type = %s and match_value = %s",
            (match_type, match_value.strip()),
        ).rowcount
        conn.commit()
    return {"deleted": int(n or 0)}


@router.post("/prune", dependencies=[Depends(require_admin)])
def admin_prune(days: int = Query(telemetry.RETENTION_DAYS, ge=1, le=365)) -> dict[str, Any]:
    deleted = telemetry.prune_old_events(days)
    return {"deleted": deleted, "retention_days": days}
