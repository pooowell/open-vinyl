export type WindowKey = "1h" | "24h" | "7d" | "30d";
export type TabKey = "overview" | "flow" | "callers" | "errors";
export type FeedFilter = "all" | "errors" | "429" | "5xx" | "slow" | "mcp";

export interface OverviewData {
  window: WindowKey;
  generated_at: string;
  kpis: {
    total_requests: number;
    rest_requests: number;
    mcp_requests: number;
    status_2xx: number;
    status_4xx: number;
    status_429: number;
    status_5xx: number;
    mcp_errors: number;
    upstash_fallbacks: number;
    db_503: number;
    zero_hits: number;
    error_rate_pct: number;
    error_5xx_pct: number;
    miss_rate_pct: number;
    p50_ms: number;
    p95_ms: number;
    max_ms: number;
    active_keys: number;
    active_anonymous: number;
    total_active_keys: number;
    total_developers: number;
  };
  series: Array<{
    ts: string;
    requests: number;
    status_4xx: number;
    status_429: number;
    status_5xx: number;
    mcp_errors: number;
  }>;
  top_errors: Array<{
    status_code: number;
    error_code: string;
    route: string;
    count: number;
    callers: number;
    last_seen: string;
    severity: "critical" | "warning" | "info";
  }>;
  health: {
    catalog_age_days: number | null;
    catalog_stale: boolean;
    db_503_in_window: number;
    upstash_fallbacks_in_window: number;
    sources: Array<{
      source: string;
      entity: string;
      dump_date: string | null;
      status: string;
      finished_at: string | null;
    }>;
  };
}

export interface RoutesData {
  window: WindowKey;
  routes: Array<{
    surface: string;
    route: string;
    query_mode: string;
    requests: number;
    share_pct: number;
    status_2xx: number;
    status_4xx: number;
    status_429: number;
    status_5xx: number;
    mcp_errors: number;
    zero_hits: number;
    miss_rate_pct: number | null;
    p50_ms: number;
    p95_ms: number;
    max_ms: number;
  }>;
  origins: Array<{
    origin_host: string;
    requests: number;
    errors: number;
    limited: number;
    callers: number;
    label: string | null;
  }>;
  clients: Array<{
    client_family: string;
    requests: number;
    errors: number;
    callers: number;
  }>;
  countries: Array<{
    country: string;
    requests: number;
    limited: number;
    callers: number;
  }>;
  asns: Array<{
    asn: string;
    requests: number;
    limited: number;
    errors: number;
    callers: number;
    label: string | null;
  }>;
}

export interface ApiKeyRow {
  key_id: number;
  key_name: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  developer_id: number;
  email: string;
  developer_name: string | null;
  plan: string;
  disabled_at: string | null;
  per_minute: number;
  per_day: number | null;
  window_requests: number;
  window_limited: number;
  window_errors: number;
  requests_30d: number;
  limited_30d: number;
  top_route: string | null;
}

export interface AnonymousCallerRow {
  caller_hash: string;
  requests: number;
  limited_minute: number;
  limited_day: number;
  status_429: number;
  status_4xx: number;
  status_5xx: number;
  avg_ms: number;
  last_seen: string;
  country: string | null;
  region: string | null;
  asn: string | null;
  client_family: string | null;
  origin_host: string | null;
  user_agent_short: string | null;
  top_route: string | null;
  label: string | null;
  label_notes: string | null;
  label_source: string | null;
}

export interface CallersData {
  window: WindowKey;
  keys: ApiKeyRow[];
  anonymous: AnonymousCallerRow[];
  plans: Array<{
    name: string;
    per_minute: number;
    per_day: number | null;
    description: string;
  }>;
  labels: Array<{
    match_type: "caller_hash" | "origin_host" | "asn" | "ua_prefix";
    match_value: string;
    label: string;
    notes: string | null;
    updated_at: string;
  }>;
}

export interface ErrorsData {
  window: WindowKey;
  summary: {
    err_400: number;
    err_401: number;
    err_403: number;
    err_404_api: number;
    err_404_scanner: number;
    err_413: number;
    err_422: number;
    err_429_minute: number;
    err_429_day: number;
    err_429_other: number;
    err_500: number;
    err_503_db: number;
    err_503_identify: number;
    mcp_tool_errors: number;
    upstash_fallbacks: number;
  };
  matrix: Array<{
    status_code: number;
    error_code: string;
    surface: string;
    route: string;
    query_mode: string;
    count: number;
    unique_callers: number;
    last_seen: string;
    sample_detail: string | null;
    severity: "critical" | "warning" | "info";
  }>;
}

export interface RequestEventRow {
  id: number;
  ts: string;
  surface: string;
  method: string;
  route: string;
  query_mode: string | null;
  mcp_tool: string | null;
  status_code: number;
  error_code: string | null;
  error_detail: string | null;
  upstash_fallback: boolean;
  duration_ms: number;
  result_count: number | null;
  caller_kind: string;
  key_id: number | null;
  caller_hash: string;
  plan: string;
  origin_host: string | null;
  client_family: string | null;
  user_agent_short: string | null;
  country: string | null;
  region: string | null;
  asn: string | null;
  key_prefix: string | null;
  key_name: string | null;
  developer_email: string | null;
  caller_label: string | null;
}

export interface RequestsData {
  window: WindowKey;
  count: number;
  events: RequestEventRow[];
}
