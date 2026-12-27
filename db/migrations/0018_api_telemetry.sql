-- 0018: API operational telemetry, hourly rollups, and admin caller labels.
--
-- Lives exclusively in the hosted database under `ops.*` and is never touched
-- by `openvinyl publish` blue/green catalog table swaps.
-- Raw client IP addresses are NEVER stored here: anonymous callers are
-- represented only by a secret-salted HMAC-SHA256 fingerprint (`caller_hash`).

create table if not exists ops.api_request_event (
    id                bigserial primary key,
    ts                timestamptz not null default now(),
    surface           text not null check (surface in ('rest', 'mcp', 'health', 'admin', 'other')),
    method            text not null,
    route             text not null,
    query_mode        text,
    mcp_tool          text,
    status_code       smallint not null,
    error_code        text,
    error_detail      text,
    upstash_fallback  boolean not null default false,
    duration_ms       integer not null,
    result_count      integer,
    caller_kind       text not null check (caller_kind in ('key', 'anonymous')),
    key_id            bigint references account.api_key(id) on delete set null,
    caller_hash       text not null,
    plan              text not null,
    origin_host       text,
    client_family     text,
    user_agent_short  text,
    country           text,
    region            text,
    asn               text
);

create index if not exists api_request_event_ts_idx
    on ops.api_request_event (ts desc);
create index if not exists api_request_event_errors_idx
    on ops.api_request_event (status_code, ts desc)
    where status_code >= 400;
create index if not exists api_request_event_caller_idx
    on ops.api_request_event (caller_hash, ts desc);
create index if not exists api_request_event_key_idx
    on ops.api_request_event (key_id, ts desc)
    where key_id is not null;
create index if not exists api_request_event_route_idx
    on ops.api_request_event (route, ts desc);

-- Hourly aggregates retained long-term for fast 24h / 7d / 30d / 90d charts.
-- `key_id = 0` represents anonymous callers so the composite primary key stays non-null.
create table if not exists ops.api_rollup_hourly (
    bucket             timestamptz not null,
    surface            text not null,
    route              text not null,
    caller_kind        text not null,
    key_id             bigint not null default 0,
    requests           integer not null default 0,
    status_2xx         integer not null default 0,
    status_4xx         integer not null default 0,
    status_401         integer not null default 0,
    status_422         integer not null default 0,
    status_429         integer not null default 0,
    status_5xx         integer not null default 0,
    mcp_errors         integer not null default 0,
    upstash_fallbacks  integer not null default 0,
    zero_hits          integer not null default 0,
    total_duration_ms  bigint not null default 0,
    max_duration_ms    integer not null default 0,
    primary key (bucket, surface, route, caller_kind, key_id)
);

create index if not exists api_rollup_hourly_bucket_idx
    on ops.api_rollup_hourly (bucket desc);

-- Admin-defined labels to identify recurring anonymous hashes, origins, ASNs, or UAs.
create table if not exists ops.caller_label (
    match_type   text not null check (match_type in ('caller_hash', 'origin_host', 'asn', 'ua_prefix')),
    match_value  text not null,
    label        text not null,
    notes        text,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now(),
    primary key (match_type, match_value)
);
