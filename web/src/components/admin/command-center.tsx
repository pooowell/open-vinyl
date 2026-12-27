"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LogoMark } from "@/components/logo";
import type {
  AnonymousCallerRow,
  ApiKeyRow,
  CallersData,
  ErrorsData,
  FeedFilter,
  OverviewData,
  RequestEventRow,
  RequestsData,
  RoutesData,
  TabKey,
  WindowKey,
} from "./types";

const WINDOWS: WindowKey[] = ["1h", "24h", "7d", "30d"];
const FEED_FILTERS: Array<{ id: FeedFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "errors", label: "Errors" },
  { id: "429", label: "429" },
  { id: "5xx", label: "5xx" },
  { id: "slow", label: "Slow >500ms" },
  { id: "mcp", label: "MCP" },
];

function fmtNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toLocaleString();
}

function fmtMs(ms: number): string {
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  return `${ms}ms`;
}

function fmtTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString("en-US", { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function fmtShortDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
}

function StatusBadge({ status, errorCode }: { status: number; errorCode?: string | null }) {
  if (status >= 500) {
    return (
      <span className="inline-block rounded bg-foreground px-1.5 py-0.5 font-mono text-[11px] font-semibold text-background">
        {status}
      </span>
    );
  }
  if (status === 429 || status === 401 || status === 403) {
    return (
      <span className="inline-block rounded border border-foreground px-1.5 py-0.5 font-mono text-[11px] text-foreground">
        {status}
      </span>
    );
  }
  return (
    <span className="inline-block rounded border border-line bg-raised px-1.5 py-0.5 font-mono text-[11px] text-secondary">
      {status}
      {errorCode === "mcp_tool_error" ? "·err" : ""}
    </span>
  );
}

interface CommandCenterProps {
  envLabel: string;
  vercelLogsUrl: string;
  vercelFirewallUrl: string;
}

export function CommandCenter({ envLabel, vercelLogsUrl, vercelFirewallUrl }: CommandCenterProps) {
  const router = useRouter();
  const [tab, setTab] = useState<TabKey>("overview");
  const [win, setWin] = useState<WindowKey>("24h");
  const [live, setLive] = useState(true);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [lastSynced, setLastSynced] = useState<string | null>(null);

  // Loaded payloads per tab
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [routesData, setRoutesData] = useState<RoutesData | null>(null);
  const [callersData, setCallersData] = useState<CallersData | null>(null);
  const [errorsData, setErrorsData] = useState<ErrorsData | null>(null);
  const [requestsData, setRequestsData] = useState<RequestsData | null>(null);

  // Filters
  const [callerSearch, setCallerSearch] = useState("");
  const [feedFilter, setFeedFilter] = useState<FeedFilter>("all");
  const [feedRoute, setFeedRoute] = useState("");
  const [feedCaller, setFeedCaller] = useState("");
  const [expandedEventId, setExpandedEventId] = useState<number | null>(null);

  // Modals
  const [keyModalOpen, setKeyModalOpen] = useState(false);
  const [newKeyEmail, setNewKeyEmail] = useState("");
  const [newKeyDevName, setNewKeyDevName] = useState("");
  const [newKeyName, setNewKeyName] = useState("");
  const [newKeyPlan, setNewKeyPlan] = useState("free");
  const [createdKeySecret, setCreatedKeySecret] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [modalBusy, setModalBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const [labelModalTarget, setLabelModalTarget] = useState<{
    match_type: "caller_hash" | "origin_host" | "asn" | "ua_prefix";
    match_value: string;
    label: string;
    notes: string;
  } | null>(null);

  const [pruneResult, setPruneResult] = useState<string | null>(null);

  const apiFetch = useCallback(
    async <T,>(path: string, init?: RequestInit): Promise<T | null> => {
      const res = await fetch(`/api/admin/${path}`, { ...init, cache: "no-store" });
      if (res.status === 401) {
        router.refresh();
        return null;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { detail?: string };
        throw new Error(body.detail || `Request failed (${res.status})`);
      }
      return (await res.json()) as T;
    },
    [router],
  );

  const fetchTabData = useCallback(async () => {
    const ov = await apiFetch<OverviewData>(`overview?window=${win}`);
    let rd: RoutesData | null = null;
    let cd: CallersData | null = null;
    let ed: ErrorsData | null = null;
    let reqs: RequestsData | null = null;

    if (tab === "flow") {
      rd = await apiFetch<RoutesData>(`routes?window=${win}`);
    } else if (tab === "callers") {
      const q = callerSearch.trim() ? `&q=${encodeURIComponent(callerSearch.trim())}` : "";
      cd = await apiFetch<CallersData>(`callers?window=${win}${q}`);
    } else if (tab === "errors") {
      const qs = new URLSearchParams({ window: win, filter: feedFilter, limit: "100" });
      if (feedRoute.trim()) qs.set("route", feedRoute.trim());
      if (feedCaller.trim()) qs.set("caller", feedCaller.trim());
      [ed, reqs] = await Promise.all([
        apiFetch<ErrorsData>(`errors?window=${win}`),
        apiFetch<RequestsData>(`requests?${qs.toString()}`),
      ]);
    }
    return { ov, rd, cd, ed, reqs };
  }, [apiFetch, win, tab, callerSearch, feedFilter, feedRoute, feedCaller]);

  const loadActiveTab = useCallback(
    async (silent = false) => {
      if (silent) setSyncing(true);
      else setLoading(true);
      setErrorBanner(null);

      try {
        const { ov, rd, cd, ed, reqs } = await fetchTabData();
        if (ov) setOverview(ov);
        if (rd) setRoutesData(rd);
        if (cd) setCallersData(cd);
        if (ed) setErrorsData(ed);
        if (reqs) setRequestsData(reqs);
        setLastSynced(fmtTime(new Date().toISOString()));
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : "Failed to fetch telemetry.");
      } finally {
        setLoading(false);
        setSyncing(false);
      }
    },
    [fetchTabData],
  );

  useEffect(() => {
    let cancelled = false;
    fetchTabData()
      .then(({ ov, rd, cd, ed, reqs }) => {
        if (cancelled) return;
        if (ov) setOverview(ov);
        if (rd) setRoutesData(rd);
        if (cd) setCallersData(cd);
        if (ed) setErrorsData(ed);
        if (reqs) setRequestsData(reqs);
        setErrorBanner(null);
        setLastSynced(fmtTime(new Date().toISOString()));
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setErrorBanner(err instanceof Error ? err.message : "Failed to fetch telemetry.");
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchTabData]);

  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => {
      void loadActiveTab(true);
    }, 30_000);
    return () => clearInterval(id);
  }, [live, loadActiveTab]);

  async function onLock() {
    await fetch("/api/admin/logout", { method: "POST" });
    router.refresh();
  }

  async function onCreateKey(e: React.FormEvent) {
    e.preventDefault();
    setModalBusy(true);
    setModalError(null);
    try {
      const data = await apiFetch<{ key: string }>("keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: newKeyEmail.trim(),
          developer_name: newKeyDevName.trim() || null,
          key_name: newKeyName.trim(),
          plan: newKeyPlan,
        }),
      });
      if (data) {
        setCreatedKeySecret(data.key);
        setCopiedKey(false);
        void loadActiveTab(true);
      }
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Failed to create key.");
    } finally {
      setModalBusy(false);
    }
  }

  async function onRevokeKey(row: ApiKeyRow) {
    if (!window.confirm(`Revoke key "${row.key_name}" (${row.prefix}…) for ${row.email}?`)) return;
    try {
      await apiFetch(`keys/${row.key_id}/revoke`, { method: "POST" });
      void loadActiveTab(true);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to revoke key.");
    }
  }

  async function onSwitchPlan(row: ApiKeyRow) {
    const nextPlan = row.plan === "partner" ? "free" : "partner";
    if (!window.confirm(`Switch ${row.email} from "${row.plan}" to "${nextPlan}"?`)) return;
    try {
      await apiFetch(`developers/${row.developer_id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan: nextPlan }),
      });
      void loadActiveTab(true);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to switch plan.");
    }
  }

  async function onToggleDeveloper(row: ApiKeyRow) {
    const disabling = !row.disabled_at;
    const verb = disabling ? "Disable" : "Re-enable";
    if (!window.confirm(`${verb} developer ${row.email} (affects all their keys)?`)) return;
    try {
      await apiFetch(`developers/${row.developer_id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ disabled: disabling }),
      });
      void loadActiveTab(true);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to update developer.");
    }
  }

  async function onSaveLabel(e: React.FormEvent) {
    e.preventDefault();
    if (!labelModalTarget) return;
    setModalBusy(true);
    setModalError(null);
    try {
      await apiFetch("labels", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          match_type: labelModalTarget.match_type,
          match_value: labelModalTarget.match_value,
          label: labelModalTarget.label.trim(),
          notes: labelModalTarget.notes.trim() || null,
        }),
      });
      setLabelModalTarget(null);
      void loadActiveTab(true);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Failed to save label.");
    } finally {
      setModalBusy(false);
    }
  }

  async function onDeleteLabel() {
    if (!labelModalTarget) return;
    setModalBusy(true);
    setModalError(null);
    try {
      const qs = new URLSearchParams({
        match_type: labelModalTarget.match_type,
        match_value: labelModalTarget.match_value,
      });
      await apiFetch(`labels?${qs.toString()}`, { method: "DELETE" });
      setLabelModalTarget(null);
      void loadActiveTab(true);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Failed to delete label.");
    } finally {
      setModalBusy(false);
    }
  }

  async function onPruneOld() {
    setPruneResult(null);
    try {
      const res = await apiFetch<{ deleted: number; retention_days: number }>("prune?days=30", {
        method: "POST",
      });
      if (res) {
        setPruneResult(`Pruned ${res.deleted.toLocaleString()} events (> ${res.retention_days}d)`);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Prune failed.");
    }
  }

  const critBadgeCount = overview ? overview.kpis.status_5xx + overview.kpis.upstash_fallbacks : 0;

  const discogsSource = overview?.health.sources.find((s) => s.source === "discogs");
  const mbSource = overview?.health.sources.find((s) => s.source === "musicbrainz");

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip bg-background text-foreground">
      {/* Sticky Solid Monochrome Header (DESIGN.md compliant) */}
      <header className="sticky top-0 z-40 border-b border-line bg-background">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <LogoMark className="h-7 w-7 shrink-0 text-foreground" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm font-semibold tracking-tight text-foreground">
                  ops.openvinyl.dev
                </span>
                <span className="hidden rounded-full border border-line bg-surface px-2 py-0.5 font-mono text-[11px] text-secondary sm:inline-block">
                  {envLabel}
                </span>
              </div>
              <p className="truncate text-xs text-faint">api.openvinyl.dev command center</p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* Window Switcher */}
            <div className="flex items-center rounded-full border border-line bg-surface p-0.5 font-mono text-xs">
              {WINDOWS.map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWin(w)}
                  className={
                    win === w
                      ? "rounded-full bg-foreground px-2.5 py-1 font-semibold text-background"
                      : "rounded-full px-2.5 py-1 text-secondary transition-colors hover:text-foreground"
                  }
                >
                  {w}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setLive((v) => !v)}
              className="hidden items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 font-mono text-xs text-foreground transition-colors hover:bg-raised sm:inline-flex"
              title="Toggle 30s auto-refresh"
            >
              {syncing ? "Syncing…" : live ? `Live · ${lastSynced ?? "30s"}` : "Paused"}
            </button>

            <button
              type="button"
              onClick={() => void loadActiveTab(true)}
              className="rounded-full border border-line bg-surface px-2.5 py-1.5 font-mono text-xs text-secondary transition-colors hover:bg-raised hover:text-foreground"
              title="Refresh now"
            >
              ↻
            </button>

            <button
              type="button"
              onClick={() => void onLock()}
              className="rounded-full border border-line bg-surface px-3 py-1.5 text-xs text-secondary transition-colors hover:bg-raised hover:text-foreground"
            >
              Lock
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <nav className="one-line flex gap-1 text-xs font-medium">
            {(
              [
                { id: "overview", label: "Overview" },
                { id: "flow", label: "Traffic Flow" },
                { id: "callers", label: "Callers & API Keys" },
                { id: "errors", label: "Error Watchtower" },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={
                  tab === item.id
                    ? "border-b-2 border-foreground px-3 py-2.5 text-foreground"
                    : "border-b-2 border-transparent px-3 py-2.5 text-secondary transition-colors hover:text-foreground"
                }
              >
                {item.label}
                {item.id === "errors" && critBadgeCount > 0 && (
                  <span className="ml-1.5 rounded-full bg-foreground px-1.5 py-0.5 font-mono text-[10px] font-semibold text-background">
                    {critBadgeCount}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-5 overflow-x-clip px-4 py-6 sm:px-6">
        {errorBanner && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-foreground bg-surface px-4 py-3 font-mono text-xs text-foreground">
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="text-secondary hover:text-foreground"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* TAB 1: OVERVIEW */}
        {tab === "overview" && (
          <section className="space-y-5">
            {/* 6-Card KPI Strip */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
              <KpiCard
                label="Requests"
                value={overview ? fmtNum(overview.kpis.total_requests) : "—"}
                sub={
                  overview
                    ? `${fmtNum(overview.kpis.rest_requests)} REST · ${fmtNum(overview.kpis.mcp_requests)} MCP`
                    : "Loading…"
                }
              />
              <KpiCard
                label="5xx Errors"
                value={overview ? fmtNum(overview.kpis.status_5xx) : "—"}
                sub={
                  overview
                    ? `${overview.kpis.error_5xx_pct}% · ${overview.kpis.db_503} DB 503`
                    : "—"
                }
              />
              <KpiCard
                label="Rate Limited"
                value={overview ? fmtNum(overview.kpis.status_429) : "—"}
                sub={overview ? `${overview.kpis.status_4xx} total 4xx` : "—"}
              />
              <KpiCard
                label="P95 Latency"
                value={overview ? fmtMs(overview.kpis.p95_ms) : "—"}
                sub={
                  overview
                    ? `p50 ${fmtMs(overview.kpis.p50_ms)} · max ${fmtMs(overview.kpis.max_ms)}`
                    : "—"
                }
              />
              <KpiCard
                label="Active Callers"
                value={
                  overview
                    ? fmtNum(overview.kpis.active_keys + overview.kpis.active_anonymous)
                    : "—"
                }
                sub={
                  overview
                    ? `${overview.kpis.active_keys} keys · ${overview.kpis.active_anonymous} anon`
                    : "—"
                }
              />
              <KpiCard
                label="Catalog Miss"
                value={overview ? `${overview.kpis.miss_rate_pct}%` : "—"}
                sub={overview ? `${fmtNum(overview.kpis.zero_hits)} zero-hit` : "—"}
              />
            </div>

            {/* Chart + System Health */}
            <div className="grid gap-4 lg:grid-cols-3">
              <div className="panel min-w-0 p-4 sm:p-5 lg:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
                  <div className="min-w-0">
                    <p className="font-mono text-xs uppercase tracking-wider text-secondary">
                      Origin Traffic &amp; Errors ({win})
                    </p>
                    <p className="mt-0.5 text-xs text-faint">
                      All authenticated, MCP, POST, and uncached GET origin hits
                    </p>
                  </div>
                  <div className="flex items-center gap-3 font-mono text-xs text-secondary">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-foreground" /> 2xx
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm border border-foreground bg-raised" /> 429/4xx
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-faint" /> 5xx
                    </span>
                  </div>
                </div>
                <TrafficBarChart series={overview?.series ?? []} loading={loading && !overview} />
              </div>

              <div className="panel min-w-0 space-y-4 p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <p className="font-mono text-xs uppercase tracking-wider text-secondary">System Health</p>
                  <span className="rounded-full border border-foreground px-2 py-0.5 font-mono text-[11px] text-foreground">
                    {overview?.health.catalog_stale || (overview?.kpis.status_5xx ?? 0) > 0
                      ? "WATCH"
                      : "NOMINAL"}
                  </span>
                </div>

                <dl className="divide-y divide-line text-xs">
                  <div className="flex items-center justify-between gap-2 py-2.5 first:pt-0">
                    <dt className="text-secondary">Discogs Dump</dt>
                    <dd className="font-mono tabular-nums text-foreground">
                      {discogsSource?.dump_date ?? "—"}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-2.5">
                    <dt className="text-secondary">MusicBrainz Sync</dt>
                    <dd className="font-mono tabular-nums text-foreground">
                      {mbSource?.dump_date ?? "—"}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-2.5">
                    <dt className="text-secondary">Catalog Age</dt>
                    <dd className="font-mono tabular-nums text-foreground">
                      {overview?.health.catalog_age_days != null
                        ? `${overview.health.catalog_age_days}d${overview.health.catalog_stale ? " (stale)" : ""}`
                        : "—"}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-2.5">
                    <dt className="text-secondary">Neon DB 503s</dt>
                    <dd className="font-mono tabular-nums text-foreground">
                      {overview?.health.db_503_in_window ?? 0}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-2.5">
                    <dt className="text-secondary">Upstash Fallbacks</dt>
                    <dd className="font-mono tabular-nums text-foreground">
                      {overview?.health.upstash_fallbacks_in_window ?? 0}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-2.5 last:pb-0">
                    <dt className="text-secondary">Active API Keys</dt>
                    <dd className="font-mono tabular-nums text-foreground">
                      {overview ? `${overview.kpis.total_active_keys} (${overview.kpis.total_developers} devs)` : "—"}
                    </dd>
                  </div>
                </dl>

                <div className="flex flex-wrap gap-2 pt-1 text-xs">
                  <a
                    href={vercelLogsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-full border border-line bg-raised px-3 py-1.5 font-mono text-foreground transition-colors hover:border-foreground"
                  >
                    Vercel Logs ↗
                  </a>
                  <a
                    href={vercelFirewallUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-full border border-line bg-raised px-3 py-1.5 font-mono text-foreground transition-colors hover:border-foreground"
                  >
                    Firewall ↗
                  </a>
                  <button
                    type="button"
                    onClick={() => void onPruneOld()}
                    className="rounded-full border border-line px-3 py-1.5 font-mono text-secondary transition-colors hover:border-foreground hover:text-foreground"
                  >
                    Prune &gt;30d
                  </button>
                </div>
                {pruneResult && <p className="font-mono text-[11px] text-secondary">{pruneResult}</p>}
              </div>
            </div>

            {/* Top Error Signals */}
            <div className="panel min-w-0 p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 pb-3">
                <p className="font-mono text-xs uppercase tracking-wider text-secondary">
                  Top Error Signals ({win})
                </p>
                <button
                  type="button"
                  onClick={() => setTab("errors")}
                  className="font-mono text-xs text-foreground underline underline-offset-4"
                >
                  Open Watchtower →
                </button>
              </div>
              {!overview || overview.top_errors.length === 0 ? (
                <p className="font-mono text-xs text-faint">
                  {loading ? "Loading error signals…" : "Zero error signals recorded in this window."}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-line font-mono text-[11px] uppercase text-faint">
                        <th className="pb-2 pr-3">Status</th>
                        <th className="pb-2 pr-3">Signal</th>
                        <th className="pb-2 pr-3">Route</th>
                        <th className="pb-2 pr-3 text-right">Hits</th>
                        <th className="pb-2 pr-3 text-right">Callers</th>
                        <th className="pb-2 text-right">Last Seen</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line font-mono tabular-nums">
                      {overview.top_errors.map((e, idx) => (
                        <tr key={`${e.status_code}-${e.error_code}-${e.route}-${idx}`}>
                          <td className="py-2.5 pr-3">
                            <StatusBadge status={e.status_code} errorCode={e.error_code} />
                          </td>
                          <td className="py-2.5 pr-3 text-foreground">{e.error_code}</td>
                          <td className="py-2.5 pr-3 text-secondary">{e.route}</td>
                          <td className="py-2.5 pr-3 text-right text-foreground">
                            {e.count.toLocaleString()}
                          </td>
                          <td className="py-2.5 pr-3 text-right text-secondary">{e.callers}</td>
                          <td className="py-2.5 text-right text-faint">{fmtShortDate(e.last_seen)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}

        {/* TAB 2: TRAFFIC FLOW */}
        {tab === "flow" && (
          <section className="space-y-5">
            <div className="panel min-w-0 p-4 sm:p-5">
              <div className="pb-3">
                <p className="font-mono text-xs uppercase tracking-wider text-secondary">
                  Destinations — Where Requests Go To ({win})
                </p>
                <p className="mt-0.5 text-xs text-faint">
                  Normalized REST routes + query modes and MCP tool invocations
                </p>
              </div>
              {!routesData || routesData.routes.length === 0 ? (
                <p className="font-mono text-xs text-faint">
                  {loading ? "Loading route traffic…" : "No requests recorded in this window yet."}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-line font-mono text-[11px] uppercase text-faint">
                        <th className="pb-2 pr-3">Surface</th>
                        <th className="pb-2 pr-3">Route / Mode</th>
                        <th className="pb-2 pr-3 text-right">Requests</th>
                        <th className="pb-2 pr-3 text-right">Share</th>
                        <th className="pb-2 pr-3 text-right">429</th>
                        <th className="pb-2 pr-3 text-right">5xx</th>
                        <th className="pb-2 pr-3 text-right">P50 / P95</th>
                        <th className="pb-2 text-right">Miss %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line font-mono tabular-nums">
                      {routesData.routes.map((r, i) => (
                        <tr key={`${r.surface}-${r.route}-${r.query_mode}-${i}`}>
                          <td className="py-2.5 pr-3 uppercase text-secondary">{r.surface}</td>
                          <td className="py-2.5 pr-3 text-foreground">
                            {r.route}
                            {r.query_mode && <span className="text-faint"> · {r.query_mode}</span>}
                          </td>
                          <td className="py-2.5 pr-3 text-right">{r.requests.toLocaleString()}</td>
                          <td className="py-2.5 pr-3 text-right text-secondary">{r.share_pct}%</td>
                          <td className="py-2.5 pr-3 text-right text-secondary">{r.status_429}</td>
                          <td className="py-2.5 pr-3 text-right text-secondary">{r.status_5xx}</td>
                          <td className="py-2.5 pr-3 text-right">
                            {fmtMs(r.p50_ms)} <span className="text-faint">/ {fmtMs(r.p95_ms)}</span>
                          </td>
                          <td className="py-2.5 text-right text-secondary">
                            {r.miss_rate_pct != null ? `${r.miss_rate_pct}%` : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <OriginListCard
                title="Top Origins / Hosts"
                empty="No origin data in this window."
                items={(routesData?.origins ?? []).map((o) => ({
                  key: o.origin_host,
                  left: o.origin_host,
                  tag: o.label,
                  right: `${o.requests.toLocaleString()} · ${o.callers} callers`,
                  onLabel:
                    o.origin_host !== "(direct / server)"
                      ? () =>
                          setLabelModalTarget({
                            match_type: "origin_host",
                            match_value: o.origin_host,
                            label: o.label ?? "",
                            notes: "",
                          })
                      : undefined,
                }))}
              />

              <OriginListCard
                title="Client Families (User-Agent)"
                empty="No client data in this window."
                items={(routesData?.clients ?? []).map((c) => ({
                  key: c.client_family,
                  left: c.client_family,
                  tag: null,
                  right: `${c.requests.toLocaleString()} · ${c.errors} err`,
                }))}
              />

              <OriginListCard
                title="Top Countries"
                empty="No country headers in this window."
                items={(routesData?.countries ?? []).map((c) => ({
                  key: c.country,
                  left: c.country,
                  tag: null,
                  right: `${c.requests.toLocaleString()} · ${c.callers} callers`,
                }))}
              />

              <OriginListCard
                title="Top Networks (ASN)"
                empty="No ASN headers in this window."
                items={(routesData?.asns ?? []).map((a) => ({
                  key: a.asn,
                  left: a.asn,
                  tag: a.label,
                  right: `${a.requests.toLocaleString()}${a.limited ? ` · ${a.limited} 429` : ""}`,
                  onLabel:
                    a.asn !== "unknown"
                      ? () =>
                          setLabelModalTarget({
                            match_type: "asn",
                            match_value: a.asn,
                            label: a.label ?? "",
                            notes: "",
                          })
                      : undefined,
                }))}
              />
            </div>
          </section>
        )}

        {/* TAB 3: CALLERS & API KEYS */}
        {tab === "callers" && (
          <section className="space-y-5">
            {/* API Key Management */}
            <div className="panel min-w-0 space-y-4 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-mono text-xs uppercase tracking-wider text-secondary">
                    API Key Management
                  </p>
                  <p className="mt-0.5 text-xs text-faint">
                    Issue keys, switch plans (free ↔ partner), disable developers, or revoke instantly
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="search"
                    value={callerSearch}
                    onChange={(e) => setCallerSearch(e.target.value)}
                    placeholder="Filter email, key, hash…"
                    className="w-44 rounded-full border border-line bg-background px-3.5 py-1.5 text-xs text-foreground placeholder:text-faint focus:border-foreground focus:outline-none sm:w-56"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setCreatedKeySecret(null);
                      setModalError(null);
                      setKeyModalOpen(true);
                    }}
                    className="rounded-full bg-foreground px-4 py-1.5 text-xs font-semibold text-background transition-opacity hover:opacity-90"
                  >
                    + Create Key
                  </button>
                </div>
              </div>

              {!callersData || callersData.keys.length === 0 ? (
                <p className="font-mono text-xs text-faint">
                  {loading ? "Loading API keys…" : "No API keys found."}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-line font-mono text-[11px] uppercase text-faint">
                        <th className="pb-2 pr-3">Developer / Key</th>
                        <th className="pb-2 pr-3">Prefix</th>
                        <th className="pb-2 pr-3">Plan</th>
                        <th className="pb-2 pr-3 text-right">{win} Reqs</th>
                        <th className="pb-2 pr-3 text-right">30d Reqs</th>
                        <th className="pb-2 pr-3 text-right">429s</th>
                        <th className="pb-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {callersData.keys.map((k) => {
                        const inactive = Boolean(k.revoked_at || k.disabled_at);
                        return (
                          <tr key={k.key_id} className={inactive ? "opacity-55" : undefined}>
                            <td className="py-3 pr-3">
                              <div className="font-medium text-foreground">
                                {k.key_name}{" "}
                                {k.revoked_at && (
                                  <span className="font-mono text-[10px] uppercase text-faint">
                                    (revoked)
                                  </span>
                                )}
                                {k.disabled_at && (
                                  <span className="font-mono text-[10px] uppercase text-faint">
                                    (disabled)
                                  </span>
                                )}
                              </div>
                              <div className="font-mono text-[11px] text-faint">{k.email}</div>
                            </td>
                            <td className="py-3 pr-3 font-mono text-secondary">{k.prefix}…</td>
                            <td className="py-3 pr-3">
                              <span
                                className={
                                  k.plan === "partner"
                                    ? "rounded-full bg-foreground px-2 py-0.5 font-mono text-[11px] font-semibold text-background"
                                    : "rounded-full border border-line bg-raised px-2 py-0.5 font-mono text-[11px] text-foreground"
                                }
                              >
                                {k.plan}
                              </span>
                            </td>
                            <td className="py-3 pr-3 text-right font-mono tabular-nums">
                              {k.window_requests.toLocaleString()}
                            </td>
                            <td className="py-3 pr-3 text-right font-mono tabular-nums text-secondary">
                              {k.requests_30d.toLocaleString()}
                            </td>
                            <td className="py-3 pr-3 text-right font-mono tabular-nums text-secondary">
                              {k.window_limited}
                            </td>
                            <td className="py-3 text-right font-mono whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void onSwitchPlan(k)}
                                  className="rounded-full border border-line bg-raised px-2.5 py-1 text-[11px] text-foreground hover:border-foreground"
                                >
                                  {k.plan === "partner" ? "→ free" : "→ partner"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void onToggleDeveloper(k)}
                                  className="rounded-full border border-line px-2.5 py-1 text-[11px] text-secondary hover:border-foreground hover:text-foreground"
                                >
                                  {k.disabled_at ? "Enable" : "Disable"}
                                </button>
                                {!k.revoked_at && (
                                  <button
                                    type="button"
                                    onClick={() => void onRevokeKey(k)}
                                    className="rounded-full border border-line px-2.5 py-1 text-[11px] text-secondary hover:border-foreground hover:text-foreground"
                                  >
                                    Revoke
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Top Anonymous Callers */}
            <div className="panel min-w-0 space-y-3 p-4 sm:p-5">
              <div>
                <p className="font-mono text-xs uppercase tracking-wider text-secondary">
                  Top Anonymous Callers ({win} · Salted Hash · Zero Raw IPs)
                </p>
                <p className="mt-0.5 text-xs text-faint">
                  Identify heavy unauthenticated apps to offer keys or tag suspected scrapers
                </p>
              </div>
              {!callersData || callersData.anonymous.length === 0 ? (
                <p className="font-mono text-xs text-faint">
                  {loading ? "Loading anonymous callers…" : "No anonymous traffic in this window."}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs font-mono tabular-nums">
                    <thead>
                      <tr className="border-b border-line text-[11px] uppercase text-faint">
                        <th className="pb-2 pr-3">Fingerprint / Label</th>
                        <th className="pb-2 pr-3">Geo / ASN</th>
                        <th className="pb-2 pr-3">Client / Origin</th>
                        <th className="pb-2 pr-3">Top Route</th>
                        <th className="pb-2 pr-3 text-right">Reqs</th>
                        <th className="pb-2 pr-3 text-right">429 (m/d)</th>
                        <th className="pb-2 text-right">Tag</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {callersData.anonymous.map((a: AnonymousCallerRow) => (
                        <tr key={a.caller_hash}>
                          <td className="py-2.5 pr-3">
                            <div className="text-foreground">{a.caller_hash}</div>
                            <div className="text-[11px] text-secondary">
                              {a.label ? `tag: ${a.label}` : <span className="text-faint">unlabeled</span>}
                            </div>
                          </td>
                          <td className="py-2.5 pr-3 text-secondary">
                            {[a.country, a.region, a.asn].filter(Boolean).join(" · ") || "—"}
                          </td>
                          <td className="py-2.5 pr-3 text-secondary">
                            {[a.client_family, a.origin_host || "direct"].filter(Boolean).join(" · ")}
                          </td>
                          <td className="py-2.5 pr-3 text-secondary">{a.top_route ?? "—"}</td>
                          <td className="py-2.5 pr-3 text-right text-foreground">
                            {a.requests.toLocaleString()}
                          </td>
                          <td className="py-2.5 pr-3 text-right">
                            {a.status_429 > 0 ? (
                              <span className="rounded border border-foreground px-1.5 py-0.5 text-[11px] text-foreground">
                                {a.limited_minute} / {a.limited_day}
                              </span>
                            ) : (
                              <span className="text-faint">0 / 0</span>
                            )}
                          </td>
                          <td className="py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setLabelModalTarget({
                                  match_type: "caller_hash",
                                  match_value: a.caller_hash,
                                  label: a.label ?? "",
                                  notes: a.label_notes ?? "",
                                })
                              }
                              className="rounded-full border border-line bg-raised px-2.5 py-1 text-[11px] text-foreground hover:border-foreground"
                            >
                              {a.label ? "Edit" : "+ Label"}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}

        {/* TAB 4: ERROR WATCHTOWER & LIVE STREAM */}
        {tab === "errors" && (
          <section className="space-y-5">
            {/* 6-Card Status Breakdown */}
            <div className="grid grid-cols-2 gap-3 font-mono tabular-nums sm:grid-cols-3 lg:grid-cols-6">
              <WatchCard
                label="500 / 503 DB"
                badge="CRIT"
                solid
                value={
                  errorsData
                    ? `${errorsData.summary.err_500} / ${errorsData.summary.err_503_db}`
                    : "—"
                }
              />
              <WatchCard
                label="429 Min / Day"
                badge="WARN"
                outlined
                value={
                  errorsData
                    ? `${errorsData.summary.err_429_minute} / ${errorsData.summary.err_429_day}`
                    : "—"
                }
              />
              <WatchCard
                label="401 / 403"
                badge="AUTH"
                outlined
                value={
                  errorsData
                    ? `${errorsData.summary.err_401} / ${errorsData.summary.err_403}`
                    : "—"
                }
              />
              <WatchCard
                label="400 / 422"
                badge="INPUT"
                value={
                  errorsData
                    ? `${errorsData.summary.err_400} / ${errorsData.summary.err_422}`
                    : "—"
                }
              />
              <WatchCard
                label="404 API / Scan"
                badge="MISS"
                value={
                  errorsData
                    ? `${errorsData.summary.err_404_api} / ${errorsData.summary.err_404_scanner}`
                    : "—"
                }
              />
              <WatchCard
                label="MCP / Redis FB"
                badge="OPS"
                value={
                  errorsData
                    ? `${errorsData.summary.mcp_tool_errors} / ${errorsData.summary.upstash_fallbacks}`
                    : "—"
                }
              />
            </div>

            {/* Grouped Error Matrix */}
            <div className="panel min-w-0 p-4 sm:p-5">
              <p className="pb-3 font-mono text-xs uppercase tracking-wider text-secondary">
                Error Matrix ({win})
              </p>
              {!errorsData || errorsData.matrix.length === 0 ? (
                <p className="font-mono text-xs text-faint">
                  {loading ? "Loading error matrix…" : "No errors recorded in this window."}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs font-mono tabular-nums">
                    <thead>
                      <tr className="border-b border-line text-[11px] uppercase text-faint">
                        <th className="pb-2 pr-3">Status</th>
                        <th className="pb-2 pr-3">Code</th>
                        <th className="pb-2 pr-3">Route</th>
                        <th className="pb-2 pr-3 text-right">Count</th>
                        <th className="pb-2 pr-3 text-right">Callers</th>
                        <th className="pb-2">Sample Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {errorsData.matrix.map((m, i) => (
                        <tr
                          key={`${m.status_code}-${m.error_code}-${m.route}-${i}`}
                          onClick={() => {
                            setFeedRoute(m.route);
                            setFeedFilter(m.status_code === 429 ? "429" : m.status_code >= 500 ? "5xx" : "errors");
                          }}
                          className="cursor-pointer transition-colors hover:bg-raised/60"
                          title="Click to filter live stream"
                        >
                          <td className="py-2.5 pr-3">
                            <StatusBadge status={m.status_code} errorCode={m.error_code} />
                          </td>
                          <td className="py-2.5 pr-3 text-foreground">{m.error_code}</td>
                          <td className="py-2.5 pr-3 text-secondary">
                            {m.route}
                            {m.query_mode ? ` · ${m.query_mode}` : ""}
                          </td>
                          <td className="py-2.5 pr-3 text-right text-foreground">
                            {m.count.toLocaleString()}
                          </td>
                          <td className="py-2.5 pr-3 text-right text-secondary">{m.unique_callers}</td>
                          <td className="max-w-xs truncate py-2.5 text-faint">
                            {m.sample_detail || "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Filterable Live Request Stream */}
            <div className="panel min-w-0 space-y-3 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono text-xs uppercase tracking-wider text-secondary">
                  Live Request Stream ({requestsData?.count ?? 0})
                </p>
                <div className="one-line flex items-center gap-1.5 font-mono text-xs">
                  {FEED_FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFeedFilter(f.id)}
                      className={
                        feedFilter === f.id
                          ? "rounded-full bg-foreground px-3 py-1 font-semibold text-background"
                          : "rounded-full border border-line bg-raised px-3 py-1 text-secondary hover:text-foreground"
                      }
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={feedRoute}
                  onChange={(e) => setFeedRoute(e.target.value)}
                  placeholder="Route (e.g. /v1/albums)"
                  className="w-44 rounded-full border border-line bg-background px-3 py-1.5 font-mono text-xs text-foreground placeholder:text-faint focus:border-foreground focus:outline-none"
                />
                <input
                  type="search"
                  value={feedCaller}
                  onChange={(e) => setFeedCaller(e.target.value)}
                  placeholder="Caller hash, key prefix, email"
                  className="w-52 rounded-full border border-line bg-background px-3 py-1.5 font-mono text-xs text-foreground placeholder:text-faint focus:border-foreground focus:outline-none"
                />
                {(feedRoute || feedCaller || feedFilter !== "all") && (
                  <button
                    type="button"
                    onClick={() => {
                      setFeedFilter("all");
                      setFeedRoute("");
                      setFeedCaller("");
                    }}
                    className="font-mono text-xs text-secondary underline underline-offset-4 hover:text-foreground"
                  >
                    Clear filters
                  </button>
                )}
              </div>

              {!requestsData || requestsData.events.length === 0 ? (
                <p className="font-mono text-xs text-faint">
                  {loading ? "Loading request stream…" : "No matching requests in this window."}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-line text-[11px] uppercase text-faint">
                        <th className="pb-2 pr-3">Time</th>
                        <th className="pb-2 pr-3">Status</th>
                        <th className="pb-2 pr-3">Route / Mode</th>
                        <th className="pb-2 pr-3">Caller</th>
                        <th className="pb-2 pr-3">Geo / Client</th>
                        <th className="pb-2 text-right">Latency</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {requestsData.events.map((ev: RequestEventRow) => {
                        const expanded = expandedEventId === ev.id;
                        const callerText =
                          ev.key_name || ev.caller_label || ev.developer_email || ev.caller_hash;
                        return (
                          <Fragment key={ev.id}>
                            <tr
                              onClick={() => setExpandedEventId(expanded ? null : ev.id)}
                              className="cursor-pointer transition-colors hover:bg-raised/60"
                            >
                              <td className="whitespace-nowrap py-2.5 pr-3 text-faint">
                                {fmtTime(ev.ts)}
                              </td>
                              <td className="whitespace-nowrap py-2.5 pr-3">
                                <StatusBadge status={ev.status_code} errorCode={ev.error_code} />
                              </td>
                              <td className="py-2.5 pr-3">
                                <div className="text-foreground">
                                  {ev.method} {ev.route}
                                  {ev.query_mode ? (
                                    <span className="text-faint"> · {ev.query_mode}</span>
                                  ) : null}
                                </div>
                                {ev.error_detail && (
                                  <div className="max-w-md truncate text-[11px] text-faint">
                                    {ev.error_detail}
                                  </div>
                                )}
                              </td>
                              <td className="whitespace-nowrap py-2.5 pr-3 text-secondary">
                                {callerText}
                              </td>
                              <td className="whitespace-nowrap py-2.5 pr-3 text-faint">
                                {[ev.country, ev.client_family].filter(Boolean).join(" · ") || "—"}
                              </td>
                              <td className="whitespace-nowrap py-2.5 text-right text-foreground">
                                {fmtMs(ev.duration_ms)}
                              </td>
                            </tr>
                            {expanded && (
                              <tr className="bg-background">
                                <td colSpan={6} className="p-3">
                                  <pre className="overflow-x-auto rounded-xl border border-line bg-surface p-3 font-mono text-[11px] text-secondary">
                                    {JSON.stringify(ev, null, 2)}
                                  </pre>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}
      </main>

      <footer className="mt-8 border-t border-line bg-background">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-5 text-xs text-faint sm:px-6">
          <span>
            © 2026{" "}
            <a
              href="https://tinyportal.studio"
              target="_blank"
              rel="noopener noreferrer"
              className="text-secondary hover:text-foreground hover:underline"
            >
              Tiny Portal LLC
            </a>{" "}
            · Private Ops Console
          </span>
          <span className="font-mono">30d raw retention · salted hashes only</span>
        </div>
      </footer>

      {/* Create API Key Modal */}
      {keyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="panel w-full max-w-md space-y-4 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground">Create API Key</h2>
              <button
                type="button"
                onClick={() => setKeyModalOpen(false)}
                className="font-mono text-xs text-secondary hover:text-foreground"
              >
                ✕
              </button>
            </div>

            {createdKeySecret ? (
              <div className="space-y-4">
                <div className="space-y-1.5 rounded-xl border border-foreground bg-background p-3.5 font-mono text-xs">
                  <p className="text-[11px] uppercase text-secondary">Shown once — copy now</p>
                  <p className="break-all text-foreground">{createdKeySecret}</p>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(createdKeySecret);
                      setCopiedKey(true);
                    }}
                    className="rounded-full bg-foreground px-4 py-1.5 text-xs font-semibold text-background"
                  >
                    {copiedKey ? "Copied" : "Copy Key"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setKeyModalOpen(false);
                      setCreatedKeySecret(null);
                      setNewKeyEmail("");
                      setNewKeyDevName("");
                      setNewKeyName("");
                    }}
                    className="rounded-full border border-line px-4 py-1.5 text-xs text-secondary hover:text-foreground"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={onCreateKey} className="space-y-3 text-xs">
                <label className="block space-y-1">
                  <span className="font-mono text-[11px] uppercase text-secondary">Developer Email</span>
                  <input
                    type="email"
                    required
                    value={newKeyEmail}
                    onChange={(e) => setNewKeyEmail(e.target.value)}
                    placeholder="dev@app.com"
                    className="w-full rounded-xl border border-line bg-background px-3 py-2 text-foreground focus:border-foreground focus:outline-none"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-mono text-[11px] uppercase text-secondary">
                    Developer / Org Name (optional)
                  </span>
                  <input
                    type="text"
                    value={newKeyDevName}
                    onChange={(e) => setNewKeyDevName(e.target.value)}
                    placeholder="Record Shop App"
                    className="w-full rounded-xl border border-line bg-background px-3 py-2 text-foreground focus:border-foreground focus:outline-none"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-mono text-[11px] uppercase text-secondary">Key Label</span>
                  <input
                    type="text"
                    required
                    value={newKeyName}
                    onChange={(e) => setNewKeyName(e.target.value)}
                    placeholder="prod-backend"
                    className="w-full rounded-xl border border-line bg-background px-3 py-2 text-foreground focus:border-foreground focus:outline-none"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-mono text-[11px] uppercase text-secondary">Plan</span>
                  <select
                    value={newKeyPlan}
                    onChange={(e) => setNewKeyPlan(e.target.value)}
                    className="w-full rounded-xl border border-line bg-background px-3 py-2 font-mono text-foreground focus:border-foreground focus:outline-none"
                  >
                    {(callersData?.plans ?? [
                      { name: "free", per_minute: 60, per_day: null, description: "Free" },
                      { name: "partner", per_minute: 600, per_day: null, description: "Partner" },
                    ]).map((p) => (
                      <option key={p.name} value={p.name}>
                        {p.name} ({p.per_minute}/min{p.per_day ? ` · ${p.per_day.toLocaleString()}/day` : ""})
                      </option>
                    ))}
                  </select>
                </label>

                {modalError && (
                  <p className="rounded-xl border border-foreground bg-background px-3 py-2 font-mono text-xs text-foreground">
                    {modalError}
                  </p>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setKeyModalOpen(false)}
                    className="rounded-full border border-line px-4 py-1.5 text-xs text-secondary hover:text-foreground"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={modalBusy}
                    className="rounded-full bg-foreground px-4 py-1.5 text-xs font-semibold text-background disabled:opacity-50"
                  >
                    {modalBusy ? "Generating…" : "Generate Key"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Caller / Origin / ASN Label Modal */}
      {labelModalTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="panel w-full max-w-md space-y-4 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground">Label Caller</h2>
              <button
                type="button"
                onClick={() => setLabelModalTarget(null)}
                className="font-mono text-xs text-secondary hover:text-foreground"
              >
                ✕
              </button>
            </div>
            <form onSubmit={onSaveLabel} className="space-y-3 text-xs">
              <p className="font-mono text-secondary">
                {labelModalTarget.match_type}:{" "}
                <span className="text-foreground">{labelModalTarget.match_value}</span>
              </p>
              <label className="block space-y-1">
                <span className="font-mono text-[11px] uppercase text-secondary">Label</span>
                <input
                  type="text"
                  required
                  value={labelModalTarget.label}
                  onChange={(e) =>
                    setLabelModalTarget({ ...labelModalTarget, label: e.target.value })
                  }
                  placeholder="e.g. Hetzner scraper / Indie vinyl app"
                  className="w-full rounded-xl border border-line bg-background px-3 py-2 text-foreground focus:border-foreground focus:outline-none"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-mono text-[11px] uppercase text-secondary">Notes</span>
                <textarea
                  rows={2}
                  value={labelModalTarget.notes}
                  onChange={(e) =>
                    setLabelModalTarget({ ...labelModalTarget, notes: e.target.value })
                  }
                  placeholder="Optional context…"
                  className="w-full rounded-xl border border-line bg-background px-3 py-2 text-foreground focus:border-foreground focus:outline-none"
                />
              </label>
              {modalError && (
                <p className="rounded-xl border border-foreground bg-background px-3 py-2 font-mono text-xs text-foreground">
                  {modalError}
                </p>
              )}
              <div className="flex items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => void onDeleteLabel()}
                  disabled={modalBusy}
                  className="font-mono text-xs text-secondary underline underline-offset-4 hover:text-foreground"
                >
                  Remove
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setLabelModalTarget(null)}
                    className="rounded-full border border-line px-4 py-1.5 text-xs text-secondary hover:text-foreground"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={modalBusy}
                    className="rounded-full bg-foreground px-4 py-1.5 text-xs font-semibold text-background disabled:opacity-50"
                  >
                    {modalBusy ? "Saving…" : "Save Label"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function KpiCard({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="panel min-w-0 p-3.5">
      <p className="font-mono text-[11px] uppercase tracking-wider text-secondary">{label}</p>
      <p className="mt-1 font-mono text-2xl font-semibold tabular-nums tracking-tight text-foreground">
        {value}
      </p>
      <p className="mt-0.5 truncate font-mono text-xs text-faint">{sub}</p>
    </div>
  );
}

function WatchCard({
  label,
  badge,
  value,
  solid,
  outlined,
}: {
  label: string;
  badge: string;
  value: string;
  solid?: boolean;
  outlined?: boolean;
}) {
  return (
    <div className="panel min-w-0 p-3">
      <div className="flex items-center justify-between gap-1">
        <span className="truncate text-[11px] text-secondary">{label}</span>
        <span
          className={
            solid
              ? "shrink-0 rounded bg-foreground px-1.5 text-[10px] font-semibold text-background"
              : outlined
                ? "shrink-0 rounded border border-foreground px-1.5 text-[10px] text-foreground"
                : "shrink-0 rounded border border-line px-1.5 text-[10px] text-faint"
          }
        >
          {badge}
        </span>
      </div>
      <p className="mt-1 text-xl font-semibold text-foreground">{value}</p>
    </div>
  );
}

function TrafficBarChart({
  series,
  loading,
}: {
  series: OverviewData["series"];
  loading: boolean;
}) {
  if (loading) {
    return (
      <div className="flex h-40 items-center justify-center border-b border-line font-mono text-xs text-faint">
        Loading timeline…
      </div>
    );
  }
  if (series.length === 0) {
    return (
      <div className="flex h-40 items-center justify-center border-b border-line font-mono text-xs text-faint">
        No traffic buckets recorded in this window yet.
      </div>
    );
  }

  const maxTotal = Math.max(1, ...series.map((s) => s.requests));
  const firstLabel = fmtShortDate(series[0]?.ts);
  const lastLabel = fmtShortDate(series[series.length - 1]?.ts);

  return (
    <div>
      <div className="flex h-40 items-end gap-1 border-b border-line pb-2 pt-2">
        {series.map((pt) => {
          const totalPct = Math.max(4, Math.round((pt.requests / maxTotal) * 100));
          const warnCount = pt.status_4xx + pt.status_429 + pt.mcp_errors;
          const critCount = pt.status_5xx;
          const critPct = critCount > 0 ? Math.max(6, Math.round((critCount / maxTotal) * 100)) : 0;
          const warnPct = warnCount > 0 ? Math.max(6, Math.round((warnCount / maxTotal) * 100)) : 0;
          const okPct = Math.max(0, totalPct - critPct - warnPct);
          return (
            <div
              key={pt.ts}
              className="flex h-full flex-1 flex-col justify-end gap-0.5"
              title={`${fmtShortDate(pt.ts)} · total: ${pt.requests}, 4xx/429: ${warnCount}, 5xx: ${critCount}`}
            >
              {critPct > 0 && (
                <div className="w-full rounded-t-[2px] bg-faint" style={{ height: `${critPct}%` }} />
              )}
              {warnPct > 0 && (
                <div
                  className="w-full border border-foreground bg-raised"
                  style={{ height: `${warnPct}%` }}
                />
              )}
              {okPct > 0 && (
                <div
                  className="w-full rounded-t-[2px] bg-foreground"
                  style={{ height: `${okPct}%` }}
                />
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between font-mono text-[11px] text-faint">
        <span>{firstLabel}</span>
        <span>{lastLabel}</span>
      </div>
    </div>
  );
}

function OriginListCard({
  title,
  empty,
  items,
}: {
  title: string;
  empty: string;
  items: Array<{
    key: string;
    left: string;
    tag: string | null;
    right: string;
    onLabel?: () => void;
  }>;
}) {
  return (
    <div className="panel min-w-0 space-y-3 p-4 sm:p-5">
      <p className="font-mono text-xs uppercase tracking-wider text-secondary">{title}</p>
      {items.length === 0 ? (
        <p className="font-mono text-xs text-faint">{empty}</p>
      ) : (
        <ul className="divide-y divide-line font-mono text-xs tabular-nums">
          {items.map((item) => (
            <li
              key={item.key}
              className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-foreground">{item.left}</span>
                {item.tag && (
                  <span className="shrink-0 rounded border border-line bg-raised px-1.5 py-0.5 text-[10px] text-secondary">
                    {item.tag}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="text-secondary">{item.right}</span>
                {item.onLabel && (
                  <button
                    type="button"
                    onClick={item.onLabel}
                    className="rounded-full border border-line px-2 py-0.5 text-[10px] text-secondary hover:border-foreground hover:text-foreground"
                  >
                    tag
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
