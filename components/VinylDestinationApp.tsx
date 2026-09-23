"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  Check,
  Cloud,
  Compass,
  Disc3,
  Grid2X2,
  Heart,
  Library,
  List,
  LoaderCircle,
  LogOut,
  Plus,
  RefreshCw,
  Radio,
  UserRound,
  Settings,
  Search,
  ScanBarcode,
  SlidersHorizontal,
  X,
} from "lucide-react";
import RecordCard from "@/components/RecordCard";
import CatalogSearch from "@/components/CatalogSearch";
import {
  discoveryGroups,
  type DiscoveryGroup,
  type DiscoveryResult,
} from "@/lib/discovery";
import { rememberSearch } from "@/lib/search-history";
import { albumId } from "@/lib/album";
import RecordDetail from "@/components/RecordDetail";
import LibraryTools from "@/components/LibraryTools";
import SignIn from "@/components/SignIn";
import GuestHome from "@/components/GuestHome";
import {
  apiRequest,
  loadRecords,
  RequestError,
  saveRecord,
  savePressing,
} from "@/lib/library-client";
import { normalizeBarcode } from "@/lib/barcode";
import { findLibraryRecord, groupBarcodeResults } from "@/lib/pressings";
import {
  applyLibraryAction,
  catalogIdentity,
  catalogSchema,
  newLibraryRecord,
  workIdentity,
  type CatalogRecord,
  type LibraryAction,
  type LibraryRecord,
  type SessionInfo,
} from "@/lib/library";

const BarcodeScanner = dynamic(() => import("@/components/BarcodeScanner"));
const CopySetup = dynamic(() => import("@/components/CopySetup"));

type View = "collection" | "wishlist" | "discover" | "search";
type Toast = { message: string; undo?: LibraryRecord; savedVersion?: number };
export function VinylDestinationApp() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [error, setError] = useState("");
  const boot = useCallback(async () => {
    try {
      const next = await apiRequest<SessionInfo>("/api/session");
      setError("");
      setSession(next);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Couldn’t connect to your library.",
      );
    }
  }, []);
  // The initial request synchronizes the session with the authentication server.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void boot();
  }, [boot]);
  if (!session)
    return (
      <main className="boot-screen">
        <Disc3 size={32} />
        <span>VINYL DESTINATION</span>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button className="button" onClick={boot}>
              Try again
            </button>
          </>
        ) : (
          <LoaderCircle
            className="spin"
            size={18}
            aria-label="Loading library"
          />
        )}
      </main>
    );
  if (session.mode === "login") return <GuestHome />;
  if (session.mode !== "cloud" && session.mode !== "local")
    return <SignIn session={session} onReady={boot} />;
  return (
    <LibraryWorkspace
      key={session.mode}
      session={{ ...session, mode: session.mode }}
      onSessionChanged={boot}
    />
  );
}

function LibraryWorkspace({
  session,
  onSessionChanged,
}: {
  session: SessionInfo & { mode: "cloud" | "local" };
  onSessionChanged: () => void;
}) {
  const [view, setView] = useState<View>("collection");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [setup, setSetup] = useState<{
    id: string;
  } | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [records, setRecords] = useState<LibraryRecord[]>([]);
  const recordsRef = useRef<LibraryRecord[]>([]);
  const deepLinkOpened = useRef(false);
  const [ready, setReady] = useState(false),
    [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<Set<string>>(new Set());
  const pendingRef = useRef(new Set<string>()),
    mutationVersion = useRef(0);
  const [toast, setToast] = useState<Toast | null>(null);
  const [filter, setFilter] = useState(""),
    [genre, setGenre] = useState("all"),
    [sort, setSort] = useState("recent"),
    [layout, setLayout] = useState("grid");
  const [selected, setSelected] = useState<CatalogRecord | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false),
    [manualOpen, setManualOpen] = useState(false);
  const [searchText, setSearchText] = useState(""),
    [searchQuery, setSearchQuery] = useState("");
  const [searchPage, setSearchPage] = useState(1),
    [searchResults, setSearchResults] = useState<CatalogRecord[]>([]);
  const [searchHasMore, setSearchHasMore] = useState(false),
    [searchBusy, setSearchBusy] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const [discovery, setDiscovery] = useState<CatalogRecord[]>([]),
    [discoveryPage, setDiscoveryPage] = useState(1);
  const [discoveryBusy, setDiscoveryBusy] = useState(false),
    [retry, setRetry] = useState(0);
  const [discoveryFilter, setDiscoveryFilter] = useState<
    "all" | DiscoveryGroup
  >("all");
  const [groups, setGroups] = useState<DiscoveryResult["groups"]>({
    related: [],
    artist: [],
    popular: [],
  });
  useEffect(() => {
    const readView = () => {
      const value = new URLSearchParams(window.location.search).get("view");
      setView(
        value === "wishlist" || value === "discover" || value === "search"
          ? value
          : "collection",
      );
      setSearchText("");
      setSearchQuery("");
      setSearchResults([]);
    };
    // Synchronize the initial view with the browser URL.
    readView();
    window.addEventListener("popstate", readView);
    return () => window.removeEventListener("popstate", readView);
  }, []);
  const searchInput = useRef<HTMLInputElement>(null);
  const putRecords = useCallback((next: LibraryRecord[]) => {
    recordsRef.current = next;
    setRecords(next);
  }, []);
  const refresh = useCallback(async () => {
    const generation = mutationVersion.current;
    setSyncing(true);
    try {
      const next = await loadRecords(session.mode);
      if (generation === mutationVersion.current && !pendingRef.current.size)
        putRecords(next);
      setError("");
      setReady(true);
      if (!deepLinkOpened.current) {
        deepLinkOpened.current = true;
        const id = new URLSearchParams(window.location.search).get("record");
        const record = next.find((r) => r.id === id);
        if (record) setSelected(record.catalog);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Your library couldn’t be loaded.",
      );
      if (err instanceof RequestError && err.status === 401) onSessionChanged();
    } finally {
      setSyncing(false);
    }
  }, [session.mode, putRecords, onSessionChanged]);
  useEffect(() => {
    // Start and track the external database subscription.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    const focus = () => {
      if (!pendingRef.current.size) void refresh();
    };
    window.addEventListener("focus", focus);
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") focus();
    }, 60_000);
    return () => {
      window.removeEventListener("focus", focus);
      clearInterval(interval);
    };
  }, [refresh]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(timer);
  }, [toast]);
  const owned = records.filter((r) => r.owned),
    wanted = records.filter((r) => r.wanted);
  const ownedKey = owned
    .map((r) => r.id)
    .sort()
    .join("|");
  const needDiscovery =
    view === "discover" ||
    (view === "search" && !searchQuery) ||
    (view === "collection" && !owned.length);
  useEffect(() => {
    if (!ready || !needDiscovery || !session.discogs) return;
    const controller = new AbortController();
    // Loading state belongs to this cancellable network request.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDiscoveryBusy(true);
    setCatalogError("");
    apiRequest<DiscoveryResult>(
      "/api/catalog",
      { kind: "discover", library: recordsRef.current, page: discoveryPage },
      "POST",
      controller.signal,
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setDiscovery(result.records);
        setGroups(result.groups);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setCatalogError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setDiscoveryBusy(false);
      });
    return () => controller.abort();
  }, [ready, needDiscovery, session.discogs, ownedKey, discoveryPage, retry]);
  useEffect(() => {
    if (!ready || view !== "search" || !searchQuery) return;
    const controller = new AbortController();
    // Loading state belongs to this cancellable network request.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSearchBusy(true);
    setCatalogError("");
    apiRequest<{ records: CatalogRecord[]; hasMore: boolean }>(
      "/api/catalog",
      { kind: "search", query: searchQuery, page: searchPage },
      "POST",
      controller.signal,
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setSearchResults((previous) =>
          searchPage === 1
            ? result.records
            : [
                ...new Map(
                  [...previous, ...result.records].map((r) => [r.id, r]),
                ).values(),
              ],
        );
        setSearchHasMore(result.hasMore);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setCatalogError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setSearchBusy(false);
      });
    return () => controller.abort();
  }, [view, searchQuery, searchPage, ready, retry]);

  async function persistRecord(
    record: LibraryRecord,
    options: {
      quiet?: boolean;
      previous?: LibraryRecord;
      message?: string;
    } = {},
  ): Promise<boolean> {
    if (pendingRef.current.has(record.id)) return false;
    pendingRef.current.add(record.id);
    setPending(new Set(pendingRef.current));
    mutationVersion.current++;
    try {
      const saved = await saveRecord(session.mode, record);
      putRecords([
        ...recordsRef.current.filter((r) => r.id !== saved.id),
        saved,
      ]);
      setError("");
      if (!options.quiet)
        setToast({
          message:
            options.message ||
            (session.mode === "cloud"
              ? "Changes saved to your library."
              : "Changes saved on this device."),
          undo: options.previous,
          savedVersion: saved.version,
        });
      return true;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "This record couldn’t be saved.",
      );
      if (err instanceof RequestError && err.status === 401) onSessionChanged();
      return false;
    } finally {
      pendingRef.current.delete(record.id);
      setPending(new Set(pendingRef.current));
    }
  }
  async function action(catalog: CatalogRecord, type: LibraryAction) {
    const previous =
      findLibraryRecord(catalog, recordsRef.current) ||
      newLibraryRecord(catalog);
    const next = applyLibraryAction(
      {
        ...previous,
        catalog: !catalog.releaseId
          ? previous.catalog
          : { ...catalog, id: previous.id },
      },
      type,
    );
    const needsSetup =
      type === "owned" && next.owned && !next.catalog.releaseId;
    if (type === "owned" && next.owned) next.setupPending = needsSetup;
    const label =
      type === "owned"
        ? "collection"
        : type === "wanted"
          ? "wishlist"
          : "recommendations";
    await persistRecord(next, {
      previous,
      message:
        type === "dismissed"
          ? "Recommendation hidden."
          : `${next[type] ? "Added to" : "Removed from"} your ${label}.`,
    });
  }
  async function confirmPressing(
    record: LibraryRecord,
    catalog: CatalogRecord,
  ) {
    const ids = [record.id, catalogIdentity(catalog)];
    if (ids.some((id) => pendingRef.current.has(id)))
      throw new Error("A save is already in progress. Try again in a moment.");
    ids.forEach((id) => pendingRef.current.add(id));
    setPending(new Set(pendingRef.current));
    mutationVersion.current++;
    try {
      const saved = await savePressing(session.mode, record, catalog);
      putRecords([
        ...recordsRef.current.filter(
          (r) => r.id !== record.id && r.id !== saved.id,
        ),
        saved,
      ]);
      setSetup((current) => (current ? { ...current, id: saved.id } : null));
      setToast(null);
      navigate("collection");
      return saved;
    } finally {
      ids.forEach((id) => pendingRef.current.delete(id));
      setPending(new Set(pendingRef.current));
    }
  }
  function openRecord(catalog: CatalogRecord) {
    const record = findLibraryRecord(catalog, recordsRef.current);
    setSelected(record?.catalog || catalog);
  }
  async function undo() {
    if (!toast?.undo) return;
    const current = recordsRef.current.find((r) => r.id === toast.undo?.id);
    if (!current || current.version !== toast.savedVersion) {
      setToast(null);
      setError(
        "This record has changed since that action. Open it to make another change.",
      );
      return;
    }
    if (
      await persistRecord(
        { ...toast.undo, version: current.version },
        { message: "Change undone." },
      )
    )
      setToast({ message: "Change undone." });
  }
  function navigate(next: View) {
    if (view === "search" && next !== "search") {
      setSearchText("");
      setSearchQuery("");
      setSearchResults([]);
      setSearchPage(1);
      setSearchHasMore(false);
      setSearchBusy(false);
    }
    setView(next);
    window.history.pushState(
      {},
      "",
      next === "collection" ? "/" : `/?view=${next}`,
    );
    setFilter("");
    setGenre("all");
    setFiltersOpen(false);
    setCatalogError("");
    window.scrollTo({ top: 0, behavior: "instant" });
    if (next === "search" && window.matchMedia("(min-width: 761px)").matches)
      setTimeout(() => searchInput.current?.focus(), 0);
  }
  function search(value: string) {
    const query = normalizeBarcode(value) || value.trim();
    if (!query) return;
    rememberSearch(session.username, query);
    setSearchText(query);
    setSearchResults([]);
    setSearchHasMore(false);
    setSearchPage(1);
    setSearchQuery(query);
    setRetry((r) => r + 1);
  }
  const barcodeDetected = useCallback(
    (code: string) => {
      rememberSearch(session.username, code);
      setScannerOpen(false);
      setView("search");
      setSearchText(code);
      setSearchQuery(code);
      setSearchPage(1);
      setSearchResults([]);
      setSearchHasMore(false);
      setCatalogError("");
      setRetry((value) => value + 1);
      window.scrollTo({ top: 0, behavior: "instant" });
    },
    [session.username],
  );
  async function signOut() {
    try {
      await apiRequest("/api/auth/sign-out", {});
      onSessionChanged();
    } catch {
      setError("Sign-out failed. Please try again.");
    }
  }
  const genres = [
    ...new Set(
      (view === "wishlist" ? wanted : owned).flatMap((r) => r.catalog.genres),
    ),
  ].sort();
  const visibleLibrary = useMemo(
    () =>
      records
        .filter((r) => (view === "wishlist" ? r.wanted : r.owned))
        .filter(
          (r) =>
            `${r.catalog.artist} ${r.catalog.title}`
              .toLowerCase()
              .includes(filter.toLowerCase()) &&
            (genre === "all" || r.catalog.genres.includes(genre)),
        )
        .sort((a, b) =>
          sort === "artist"
            ? a.catalog.artist.localeCompare(b.catalog.artist)
            : sort === "title"
              ? a.catalog.title.localeCompare(b.catalog.title)
              : b.addedAt.localeCompare(a.addedAt),
        ),
    [records, view, filter, genre, sort],
  );
  const recordMap = new Map(records.map((r) => [r.id, r]));
  const excludedWorks = new Set(
    records
      .filter((r) => r.owned || r.wanted || r.dismissed)
      .flatMap((r) => [
        workIdentity(r.catalog),
        albumId(r.catalog.artist, r.catalog.title),
      ]),
  );
  const visibleDiscovery = discovery.filter(
    (r) =>
      !excludedWorks.has(workIdentity(r)) &&
      !excludedWorks.has(albumId(r.artist, r.title)) &&
      (view !== "discover" ||
        discoveryFilter === "all" ||
        groups[discoveryFilter].includes(r.id)),
  );
  const inLibrary = view === "collection" || view === "wishlist",
    activeCount = view === "wishlist" ? wanted.length : owned.length;
  const barcodeQuery = view === "search" ? normalizeBarcode(searchQuery) : null;
  const catalogList =
    view === "search" && searchQuery
      ? barcodeQuery
        ? groupBarcodeResults(searchResults, barcodeQuery)
        : searchResults
      : visibleDiscovery;
  for (const catalog of catalogList) {
    const existing = findLibraryRecord(catalog, records);
    if (existing) recordMap.set(catalog.id, existing);
  }
  const setupRecord = setup
    ? records.find((record) => record.id === setup.id)
    : undefined;
  const catalogLoading =
    view === "search" && searchQuery ? searchBusy : discoveryBusy;
  const cardProps = {
    records: recordMap,
    pending,
    onOpen: openRecord,
    onAction: action,
  };
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a
          className="brand"
          href={process.env.NEXT_PUBLIC_APP_BASE_PATH || "/"}
        >
          <Disc3 size={25} strokeWidth={1.5} />
          <span>
            VINYL <br />
            DESTINATION
          </span>
        </a>
        <div className="mobile-social-links">
          <Link href="/feed" aria-label="Feed">
            <Radio size={19} />
          </Link>
          <Link
            className="mobile-account"
            href={`/u/${session.username}`}
            aria-label="Your profile"
          >
            {session.username.slice(0, 1).toUpperCase()}
          </Link>
        </div>
        <div className="sidebar-section-label">LIBRARY</div>
        <nav className="main-nav" aria-label="Library navigation">
          <button
            aria-current={view === "collection" ? "page" : undefined}
            onClick={() => navigate("collection")}
          >
            <Library size={17} />
            Collection
            <span className="nav-count">
              {owned.length.toString().padStart(2, "0")}
            </span>
          </button>
          <button
            aria-current={view === "wishlist" ? "page" : undefined}
            onClick={() => navigate("wishlist")}
          >
            <Heart size={17} />
            Wishlist
            <span className="nav-count">
              {wanted.length.toString().padStart(2, "0")}
            </span>
          </button>
          <button
            className="mobile-scan"
            onClick={() => setScannerOpen(true)}
            aria-label="Scan a barcode"
          >
            <span className="scan-nav-icon">
              <ScanBarcode size={22} />
            </span>
            Scan
          </button>
          <button
            aria-current={view === "discover" ? "page" : undefined}
            onClick={() => navigate("discover")}
          >
            <Compass size={17} />
            Discover
            <ArrowRight className="nav-arrow" size={14} />
          </button>
          <button
            aria-current={view === "search" ? "page" : undefined}
            onClick={() => navigate("search")}
          >
            <Search size={17} />
            Search
          </button>
        </nav>
        <div className="sidebar-bottom">
          <Link className="tools-link" href="/feed">
            <Radio size={16} />
            Feed
          </Link>
          <Link className="tools-link" href={`/u/${session.username}`}>
            <UserRound size={16} />
            Your profile
          </Link>
          <Link className="tools-link" href="/settings">
            <Settings size={16} />
            Settings
          </Link>
          <button className="tools-link" onClick={() => setToolsOpen(true)}>
            <ArrowDownToLine size={15} />
            Import & export
          </button>
          <div className="account-row">
            <span className="avatar">
              {session.username.slice(0, 1).toUpperCase()}
            </span>
            <div>
              <strong>{session.username}</strong>
              <span>Your library</span>
            </div>
            {session.mode === "cloud" && (
              <button
                className="icon-button"
                onClick={signOut}
                aria-label="Sign out"
              >
                <LogOut size={15} />
              </button>
            )}
          </div>
        </div>
      </aside>
      <main className="workspace">
        <header className="workspace-top">
          <span className="breadcrumb">
            Library <span>/</span>{" "}
            {view === "collection"
              ? "Collection"
              : view === "wishlist"
                ? "Wishlist"
                : view === "discover"
                  ? "Discover"
                  : "Search"}
          </span>
          <div className="workspace-status">
            {syncing || pending.size ? (
              <LoaderCircle size={13} className="spin" />
            ) : session.mode === "cloud" ? (
              <Cloud size={14} />
            ) : (
              <span className="status-dot" />
            )}
            {pending.size
              ? "Saving…"
              : syncing
                ? "Updating…"
                : session.mode === "cloud"
                  ? "Connected"
                  : "On this device"}
            <button
              className="icon-button"
              onClick={() => void refresh()}
              aria-label="Refresh library"
              disabled={syncing}
            >
              <RefreshCw size={13} />
            </button>
          </div>
        </header>
        <div className="workspace-content">
          <div className="page-heading">
            <div>
              <h1>
                {view === "collection"
                  ? "Collection"
                  : view === "wishlist"
                    ? "Wishlist"
                    : view === "discover"
                      ? "Discover"
                      : "Search"}
                <span className="title-period">.</span>
              </h1>
              <p>
                {view === "collection"
                  ? `${owned.length} ${owned.length === 1 ? "record" : "records"} in your library`
                  : view === "wishlist"
                    ? `${wanted.length} ${wanted.length === 1 ? "record" : "records"} on your wishlist`
                    : view === "discover"
                      ? `${visibleDiscovery.length} recommendations`
                      : "Search by artist, album, or barcode."}
              </p>
            </div>
            <div className="page-actions">
              <button
                className="button scan-trigger"
                onClick={() => setScannerOpen(true)}
              >
                <ScanBarcode size={17} />
                Scan barcode
              </button>
              <button
                className="button primary add-record"
                aria-label="Add record"
                onClick={() => navigate("search")}
              >
                <Plus size={16} />
                <span>Add record</span>
              </button>
            </div>
          </div>
          {error && (
            <div className="error-banner" role="alert">
              <span>{error}</span>
              <button onClick={() => void refresh()}>Refresh</button>
              <button
                className="icon-button"
                onClick={() => setError("")}
                aria-label="Dismiss error"
              >
                <X size={15} />
              </button>
            </div>
          )}
          {!session.discogs && (
            <p className="notice">
              Catalog search is not connected yet. You can still add a record
              manually.
            </p>
          )}
          {inLibrary && activeCount > 0 && (
            <div className="library-toolbar">
              <label className="filter-input">
                <Search size={15} />
                <input
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder={`Search your ${view}`}
                  aria-label={`Search your ${view}`}
                />
              </label>
              <div
                className={`toolbar-right ${filtersOpen ? "filters-open" : ""}`}
              >
                <button
                  className="button mobile-filter"
                  onClick={() => setFiltersOpen((value) => !value)}
                  aria-expanded={filtersOpen}
                  aria-label="Filter and sort records"
                >
                  <SlidersHorizontal size={16} />
                  Filter & sort
                  {genre !== "all" && <span className="filter-active-dot" />}
                </button>
                <label className="select-control">
                  <SlidersHorizontal size={13} />
                  <select
                    value={genre}
                    onChange={(e) => setGenre(e.target.value)}
                    aria-label="Filter by genre"
                  >
                    <option value="all">All genres</option>
                    {genres.map((g) => (
                      <option key={g}>{g}</option>
                    ))}
                  </select>
                </label>
                <label className="select-control">
                  <select
                    value={sort}
                    onChange={(e) => setSort(e.target.value)}
                    aria-label="Sort records"
                  >
                    <option value="recent">Recently added</option>
                    <option value="artist">Artist A–Z</option>
                    <option value="title">Title A–Z</option>
                  </select>
                </label>
                <div className="view-controls">
                  <button
                    className={layout === "grid" ? "active" : ""}
                    aria-label="Grid view"
                    aria-pressed={layout === "grid"}
                    onClick={() => setLayout("grid")}
                  >
                    <Grid2X2 size={15} />
                  </button>
                  <button
                    className={layout === "list" ? "active" : ""}
                    aria-label="List view"
                    aria-pressed={layout === "list"}
                    onClick={() => setLayout("list")}
                  >
                    <List size={17} />
                  </button>
                </div>
              </div>
            </div>
          )}
          {view === "search" && (
            <CatalogSearch
              value={searchText}
              onChange={setSearchText}
              onSearch={search}
              onScan={() => setScannerOpen(true)}
              busy={searchBusy}
              inputRef={searchInput}
              username={session.username}
            />
          )}
          {!ready ? (
            error ? (
              <div className="empty-state">
                <Library size={30} strokeWidth={1} />
                <h2>Your records couldn’t be loaded.</h2>
                <button className="button" onClick={() => void refresh()}>
                  Try again
                </button>
              </div>
            ) : (
              <SkeletonGrid />
            )
          ) : inLibrary && activeCount > 0 ? (
            visibleLibrary.length ? (
              <RecordGrid
                {...cardProps}
                catalogs={visibleLibrary.map((r) => r.catalog)}
                list={layout === "list"}
                collection={view === "collection"}
                wishlist={view === "wishlist"}
              />
            ) : (
              <div className="empty-state">
                <Search size={30} strokeWidth={1} />
                <h2>No records match.</h2>
                <p>Try another title, artist, or genre.</p>
                <button
                  className="button"
                  onClick={() => {
                    setFilter("");
                    setGenre("all");
                  }}
                >
                  Clear filters
                </button>
              </div>
            )
          ) : inLibrary && activeCount === 0 ? (
            <>
              <div className="empty-state">
                <Disc3 size={36} strokeWidth={1} />
                <h2>
                  {view === "collection"
                    ? "No records yet."
                    : "No wishlist items."}
                </h2>
                <p>
                  {view === "collection"
                    ? "Add a record or import your library."
                    : "Select Wishlist to save an album."}
                </p>
                <div className="empty-actions">
                  <button
                    className="button primary"
                    onClick={() => navigate("search")}
                  >
                    Find a record <ArrowRight size={14} />
                  </button>
                  <button className="button" onClick={() => setToolsOpen(true)}>
                    Import your library
                  </button>
                </div>
              </div>
              {view === "collection" && (
                <>
                  <div className="section-heading">
                    <h2>Recommendations</h2>
                    <button
                      className="text-button"
                      onClick={() => navigate("discover")}
                    >
                      Explore records <ArrowRight size={14} />
                    </button>
                  </div>
                  {discoveryBusy && !discovery.length ? (
                    <SkeletonGrid />
                  ) : (
                    <RecordGrid
                      {...cardProps}
                      catalogs={visibleDiscovery.slice(0, 8)}
                      listen
                    />
                  )}
                </>
              )}
            </>
          ) : (
            <>
              <div className="section-heading">
                <h2>
                  {view === "discover"
                    ? "Recommendations"
                    : searchQuery
                      ? barcodeQuery
                        ? "Album matches"
                        : `Results for “${searchQuery}”`
                      : "Recommendations"}
                </h2>
                {view === "discover" ? (
                  <button
                    className="text-button"
                    onClick={() =>
                      setDiscoveryPage((p) => (p < 20 ? p + 1 : 1))
                    }
                    disabled={discoveryBusy}
                  >
                    <RefreshCw
                      className={discoveryBusy ? "spin" : ""}
                      size={13}
                    />
                    More recommendations
                  </button>
                ) : (
                  <button
                    className="text-button"
                    onClick={() => setManualOpen(true)}
                  >
                    Add manually <Plus size={13} />
                  </button>
                )}
              </div>
              {view === "discover" && (
                <div
                  className="discovery-filters"
                  aria-label="Recommendation categories"
                >
                  {(["all", ...Object.keys(discoveryGroups)] as const).map(
                    (key) => {
                      const group = key as "all" | DiscoveryGroup;
                      return (
                        <button
                          key={group}
                          type="button"
                          aria-pressed={discoveryFilter === group}
                          onClick={() => setDiscoveryFilter(group)}
                        >
                          {group === "all" ? "All" : discoveryGroups[group]}
                        </button>
                      );
                    },
                  )}
                </div>
              )}
              {catalogLoading && !catalogList.length ? (
                <SkeletonGrid />
              ) : catalogList.length ? (
                <RecordGrid
                  {...cardProps}
                  catalogs={catalogList}
                  dismissible={view === "discover" && owned.length > 0}
                  listen={view === "discover" || !searchQuery}
                  wishlistFirst={view === "discover"}
                />
              ) : (
                !catalogError && (
                  <div className="empty-state">
                    <Search size={30} strokeWidth={1} />
                    <h2>
                      {view === "search"
                        ? "No records found."
                        : "No recommendations."}
                    </h2>
                    <p>
                      {view === "search"
                        ? "Try the artist name or add your record manually."
                        : "Select More recommendations to load another set."}
                    </p>
                  </div>
                )
              )}
              {view === "search" && searchQuery && searchHasMore && (
                <div className="load-more">
                  <button
                    className="button"
                    disabled={searchBusy}
                    onClick={() => setSearchPage((p) => p + 1)}
                  >
                    {searchBusy
                      ? "Loading…"
                      : barcodeQuery
                        ? "More matches"
                        : "More pressings"}
                    <Plus size={14} />
                  </button>
                </div>
              )}
            </>
          )}
          {catalogError && (
            <div className="error-banner" role="alert">
              <span>{catalogError}</span>
              <button onClick={() => setRetry((r) => r + 1)}>Try again</button>
            </div>
          )}
          <footer className="workspace-footer">
            <span>
              VINYL DESTINATION
              <span className="workspace-credits">
                <a
                  href="https://www.discogs.com/"
                  target="_blank"
                  rel="noreferrer"
                >
                  Data provided by Discogs ↗
                </a>
                <a
                  href="https://coverartarchive.org/"
                  target="_blank"
                  rel="noreferrer"
                >
                  Artwork from Cover Art Archive ↗
                </a>
              </span>
            </span>
            <button onClick={() => setToolsOpen(true)}>
              Library tools <ArrowRight size={12} />
            </button>
          </footer>
        </div>
      </main>
      {toast && (
        <div className="toast" role="status" aria-live="polite">
          <Check size={16} />
          <span>{toast.message}</span>
          {toast.undo && <button onClick={undo}>Undo</button>}
          <button
            className="icon-button"
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
          >
            <X size={13} />
          </button>
        </div>
      )}
      {scannerOpen && (
        <BarcodeScanner
          onClose={() => setScannerOpen(false)}
          onDetected={barcodeDetected}
        />
      )}
      {selected && (
        <RecordDetail
          key={selected.id}
          catalog={selected}
          record={recordMap.get(selected.id)}
          busy={pending.has(selected.id)}
          onClose={() => setSelected(null)}
          onAction={(type, catalog) => void action(catalog, type)}
          onSave={persistRecord}
          onSetup={() => {
            const record = recordMap.get(selected.id);
            if (record) {
              setSelected(null);
              setSetup({ id: record.id });
            }
          }}
          onFindPressing={() => {
            setSearchText(`${selected.artist} ${selected.title}`);
            setSearchQuery(`${selected.artist} ${selected.title}`);
            setSearchPage(1);
            setSelected(null);
            navigate("search");
          }}
        />
      )}
      {setupRecord && (
        <CopySetup
          record={setupRecord}
          onClose={() => setSetup(null)}
          onPressing={confirmPressing}
        />
      )}
      {toolsOpen && (
        <LibraryTools
          records={records}
          mode={session.mode}
          onSignOut={session.mode === "cloud" ? signOut : undefined}
          onSave={(record) => persistRecord(record, { quiet: true })}
          onClose={() => setToolsOpen(false)}
          onManual={() => {
            setToolsOpen(false);
            setManualOpen(true);
          }}
        />
      )}
      {manualOpen && (
        <ManualRecord
          onClose={() => setManualOpen(false)}
          onSave={async (record) => {
            const success = await persistRecord(record, {
              message: "Record added to your library.",
            });
            if (success) setManualOpen(false);
            return success;
          }}
        />
      )}
    </div>
  );
}

function SkeletonGrid() {
  return (
    <div
      className="record-grid skeleton-grid"
      role="status"
      aria-label="Loading records"
    >
      {Array.from({ length: 8 }, (_, index) => (
        <div key={index}>
          <div className="skeleton-cover" />
          <div className="skeleton-line" />
          <div className="skeleton-line short" />
        </div>
      ))}
    </div>
  );
}
function ManualRecord({
  onClose,
  onSave,
}: {
  onClose: () => void;
  onSave: (record: LibraryRecord) => Promise<boolean>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const catalog = catalogSchema.parse({
        id: `manual:${crypto.randomUUID()}`,
        artist: data.get("artist"),
        title: data.get("title"),
        year: data.get("year") || undefined,
        source: "manual",
      });
      const record = newLibraryRecord(catalog);
      record[data.get("destination") === "wishlist" ? "wanted" : "owned"] =
        true;
      if (!(await onSave(record)))
        setError(
          "This record couldn’t be saved. Your details are still here; try again.",
        );
    } catch {
      setError("Check the artist, title, and year.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      className="tools-dialog manual-dialog"
      ref={dialog}
      onCancel={onClose}
      aria-labelledby="manual-title"
    >
      <header className="drawer-header">
        <h2 id="manual-title">Add a record</h2>
        <button
          className="icon-button"
          onClick={onClose}
          aria-label="Close manual record"
        >
          <X size={18} />
        </button>
      </header>
      <p className="muted">
        Start with what you know. You can find the pressing later.
      </p>
      <form className="detail-form" onSubmit={save}>
        <label>
          Artist
          <input name="artist" required maxLength={500} />
        </label>
        <label>
          Album title
          <input name="title" required maxLength={500} />
        </label>
        <label>
          Year <span className="muted">(optional)</span>
          <input
            name="year"
            inputMode="numeric"
            pattern="[0-9]{4}"
            maxLength={4}
          />
        </label>
        <label>
          Save to
          <select name="destination">
            <option value="collection">Collection</option>
            <option value="wishlist">Wishlist</option>
          </select>
        </label>
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        <button className="button primary" disabled={busy}>
          {busy ? "Saving…" : "Add record"}
          <Plus size={15} />
        </button>
      </form>
    </dialog>
  );
}

function RecordGrid({
  catalogs,
  records,
  pending,
  onOpen,
  onAction,
  list = false,
  dismissible = false,
  collection = false,
  wishlist = false,
  listen = false,
  wishlistFirst = false,
}: {
  catalogs: CatalogRecord[];
  records: Map<string, LibraryRecord>;
  pending: Set<string>;
  onOpen: (catalog: CatalogRecord) => void;
  onAction: (catalog: CatalogRecord, action: LibraryAction) => void;
  list?: boolean;
  dismissible?: boolean;
  collection?: boolean;
  wishlist?: boolean;
  listen?: boolean;
  wishlistFirst?: boolean;
}) {
  return (
    <div
      className={`record-grid ${list ? "list-view" : ""}${wishlist ? " wishlist-grid" : ""}`}
    >
      {catalogs.map((catalog, index) => (
        <RecordCard
          key={catalog.id}
          catalog={catalog}
          record={records.get(catalog.id)}
          busy={pending.has(records.get(catalog.id)?.id || catalog.id)}
          priority={index < 4}
          collection={collection}
          wishlist={wishlist}
          listen={listen}
          wishlistFirst={wishlistFirst}
          onOpen={() => onOpen(catalog)}
          onAction={(type) => onAction(catalog, type)}
          onDismiss={
            dismissible ? () => onAction(catalog, "dismissed") : undefined
          }
        />
      ))}
    </div>
  );
}
