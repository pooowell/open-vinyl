"use client";

import {
  Check,
  ChevronLeft,
  ChevronRight,
  Library,
  ListMusic,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Sparkles,
  Upload,
  X
} from "lucide-react";
import Image from "next/image";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { amazonVinylSearchUrl, safeDiscogsUrl } from "@/lib/externalLinks";
import {
  DISCOVER_PAGE_SIZE,
  INITIAL_DISCOVER_COUNT,
  nextVisibleAlbumCount,
  shouldLoadMoreDiscovery
} from "@/lib/feed";
import { parseSpotifyFiles } from "@/lib/spotifyImport";
import {
  buildAlbumCandidates,
  listByStatus,
  mergeAlbumLists,
  rankRecommendations
} from "@/lib/recommendations";
import {
  defaultLibraryState,
  loadLibraryState,
  loadSettings,
  saveLibraryState,
  saveSettings,
  updateAlbumStatus
} from "@/lib/storage";
import {
  applyLocalAlbumState,
  albumDetailLine,
  nextSpotlightIndex,
  previousSpotlightIndex,
  shouldShowTracklistGhost,
  visibleAlbumTags
} from "@/lib/spotlight";
import { SPOTIFY_IMPORT_STEPS } from "@/lib/spotifyInstructions";
import type { AlbumDetails, AlbumStatus, DiscogsAlbum, LibraryState, StoredAlbum } from "@/lib/types";

const APP_BASE_PATH = (process.env.NEXT_PUBLIC_APP_BASE_PATH ?? "").replace(/\/$/, "");
const DISCOVERY_PAGE_SIZE = 40;

type View = "discover" | "want" | "collection" | "import" | "search";

const views: Array<{ id: View; label: string; icon: React.ComponentType<{ size?: number }> }> = [
  { id: "discover", label: "Discover", icon: ListMusic },
  { id: "want", label: "Wishlist", icon: ShoppingBag },
  { id: "collection", label: "Collection", icon: Library },
  { id: "import", label: "Import", icon: Upload },
  { id: "search", label: "Search", icon: Search }
];

export function VinylDestinationApp() {
  const [state, setState] = useState<LibraryState>(defaultLibraryState);
  const [activeView, setActiveView] = useState<View>("discover");
  const [isReady, setIsReady] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importMessage, setImportMessage] = useState("");
  const [discoveryStatus, setDiscoveryStatus] = useState("Loading Discogs sections...");
  const [trending, setTrending] = useState<StoredAlbum[]>([]);
  const [classics, setClassics] = useState<StoredAlbum[]>([]);
  const [discoveryPage, setDiscoveryPage] = useState(1);
  const [hasMoreDiscovery, setHasMoreDiscovery] = useState(true);
  const [isLoadingMoreDiscovery, setIsLoadingMoreDiscovery] = useState(false);
  const [visibleDiscoverCount, setVisibleDiscoverCount] = useState(INITIAL_DISCOVER_COUNT);
  const [spotlightQueue, setSpotlightQueue] = useState<StoredAlbum[]>([]);
  const [spotlightAlbum, setSpotlightAlbum] = useState<StoredAlbum | null>(null);
  const [spotlightDetails, setSpotlightDetails] = useState<AlbumDetails | null>(null);
  const [isSpotlightLoading, setIsSpotlightLoading] = useState(false);
  const [spotlightError, setSpotlightError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const [library, settings] = await Promise.all([
        loadLibraryState(),
        Promise.resolve(loadSettings())
      ]);
      if (cancelled) return;
      setState(library);
      setActiveView(asView(settings.activeView));
      setIsReady(true);
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!isReady) return;
    saveLibraryState(state);
  }, [state, isReady]);

  useEffect(() => {
    saveSettings({ activeView });
  }, [activeView]);

  const personalized = useMemo(
    () => rankRecommendations(buildAlbumCandidates(state.tracks, state.albums), state.albums).slice(0, 18),
    [state.albums, state.tracks]
  );
  const owned = useMemo(() => listByStatus(state.albums, "owned"), [state.albums]);
  const wanted = useMemo(() => listByStatus(state.albums, "want"), [state.albums]);
  const dismissed = useMemo(() => listByStatus(state.albums, "dismissed"), [state.albums]);
  const discoverFeed = useMemo(
    () =>
      mergeDiscoverFeed([
        ...personalized.map((album) => withSourceTag(album, "Personalized")),
        ...trending.map((album) => withSourceTag(album, "Trending")),
        ...classics.map((album) => withSourceTag(album, "Top 100"))
      ])
        .map((album) => applyLocalAlbumState(album, state.albums))
        .filter((album): album is StoredAlbum => Boolean(album)),
    [classics, personalized, state.albums, trending]
  );
  const visibleDiscoverFeed = useMemo(
    () => discoverFeed.slice(0, visibleDiscoverCount),
    [discoverFeed, visibleDiscoverCount]
  );

  useEffect(() => {
    let cancelled = false;

    async function loadInitialDiscovery() {
      try {
        const { trending: nextTrending, classics: nextClassics } = await fetchDiscoveryPage(1);
        if (cancelled) return;

        setTrending(nextTrending);
        setClassics(nextClassics);
        setDiscoveryPage(1);
        setHasMoreDiscovery(
          nextTrending.length === DISCOVERY_PAGE_SIZE || nextClassics.length === DISCOVERY_PAGE_SIZE
        );
        setDiscoveryStatus("");
      } catch (error) {
        if (!cancelled) {
          setDiscoveryStatus(error instanceof Error ? error.message : "Discogs sections unavailable.");
        }
      }
    }

    loadInitialDiscovery();
    return () => {
      cancelled = true;
    };
  }, []);

  async function refreshDiscovery() {
    setVisibleDiscoverCount(INITIAL_DISCOVER_COUNT);
    setDiscoveryPage(1);
    setHasMoreDiscovery(true);
    setDiscoveryStatus("Loading Discogs sections...");
    await loadDiscoveryPage(1, true);
  }

  async function loadDiscoveryPage(page: number, replace = false) {
    try {
      const { trending: nextTrending, classics: nextClassics } = await fetchDiscoveryPage(page);
      setTrending((current) => replace ? nextTrending : appendUniqueAlbums(current, nextTrending));
      setClassics((current) => replace ? nextClassics : appendUniqueAlbums(current, nextClassics));
      setDiscoveryPage(page);
      setHasMoreDiscovery(
        nextTrending.length === DISCOVERY_PAGE_SIZE || nextClassics.length === DISCOVERY_PAGE_SIZE
      );
      setDiscoveryStatus("");
    } catch (error) {
      setDiscoveryStatus(error instanceof Error ? error.message : "Discogs sections unavailable.");
    }
  }

  useEffect(() => {
    if (!spotlightAlbum) return;
    let cancelled = false;

    async function loadDetails(album: StoredAlbum) {
      setIsSpotlightLoading(true);
      setSpotlightError("");
      setSpotlightDetails(null);

      try {
        const response = await fetchJson<{ details: AlbumDetails }>("/api/discogs/detail", {
          method: "POST",
          body: JSON.stringify({ album })
        });
        if (!cancelled) setSpotlightDetails(response.details);
      } catch (error) {
        if (!cancelled) {
          setSpotlightError(error instanceof Error ? error.message : "Could not load album details.");
        }
      } finally {
        if (!cancelled) setIsSpotlightLoading(false);
      }
    }

    loadDetails(spotlightAlbum);
    return () => {
      cancelled = true;
    };
  }, [spotlightAlbum]);

  async function loadMoreDiscover() {
    if (!shouldLoadMoreDiscovery(visibleDiscoverCount, discoverFeed.length)) {
      setVisibleDiscoverCount((current) => nextVisibleAlbumCount(current, discoverFeed.length));
      return;
    }

    if (!hasMoreDiscovery || isLoadingMoreDiscovery) return;

    setIsLoadingMoreDiscovery(true);
    setVisibleDiscoverCount((current) => current + DISCOVER_PAGE_SIZE);
    try {
      await loadDiscoveryPage(discoveryPage + 1);
    } finally {
      setIsLoadingMoreDiscovery(false);
    }
  }

  async function importFiles(files: FileList | null) {
    if (!files || files.length === 0) return;

    setIsImporting(true);
    setImportMessage("Parsing files locally...");

    try {
      const result = await parseSpotifyFiles(Array.from(files));
      const mergedAlbums = mergeAlbumLists(state.albums, result.albums);
      const nextState = {
        ...state,
        albums: mergedAlbums,
        tracks: [...state.tracks, ...result.tracks],
        imports: [...result.summaries, ...state.imports]
      };
      setState(nextState);
      setImportMessage(
        `Imported ${result.tracks.length} tracks and ${result.albums.length} album candidates locally.${
          result.errors.length ? ` ${result.errors.length} file issue found.` : ""
        }`
      );
      setActiveView("discover");
      await enrichImportedAlbums(result.albums.slice(0, 24));
    } catch (error) {
      setImportMessage(error instanceof Error ? error.message : "Import failed.");
    } finally {
      setIsImporting(false);
    }
  }

  async function enrichImportedAlbums(albums: StoredAlbum[]) {
    if (albums.length === 0) return;
    try {
      const response = await fetchJson<{ albums: Partial<StoredAlbum>[] }>("/api/discogs/enrich", {
        method: "POST",
        body: JSON.stringify({
          albums: albums.map((album) => ({
            id: album.id,
            artist: album.artist,
            title: album.title
          }))
        })
      });

      setState((current) => {
        const nextAlbums = { ...current.albums };
        for (const update of response.albums) {
          if (!update.id || !nextAlbums[update.id]) continue;
          nextAlbums[update.id] = {
            ...nextAlbums[update.id],
            ...update,
            lastUpdated: Date.now()
          };
        }
        return { ...current, albums: nextAlbums, updatedAt: Date.now() };
      });
    } catch {
      setImportMessage((message) => `${message} Discogs enrichment can be retried from Discover.`);
    }
  }

  function setAlbumStatus(album: StoredAlbum, status: AlbumStatus | undefined) {
    setState((current) => updateAlbumStatus(current, album, status));
  }

  const currentTitle = viewTitle(activeView);

  return (
    <div className="app-shell">
      <aside className="side-nav">
        <div className="brand">
          <Image
            className="brand-logo"
            src={`${APP_BASE_PATH}/vinyl-destination-logo-transparent.png`}
            alt="Vinyl Destination"
            width={380}
            height={195}
            priority
          />
        </div>

        <nav className="nav-list" aria-label="Vinyl Destination">
          {views.map((view) => {
            const Icon = view.icon;
            return (
              <button
                key={view.id}
                className={`nav-button ${activeView === view.id ? "active" : ""}`}
                type="button"
                onClick={() => setActiveView(view.id)}
              >
                <Icon size={16} />
                {view.label}
              </button>
            );
          })}
        </nav>

        <div className="side-stats">
          <div>
            <strong>{owned.length}</strong> already own
          </div>
          <div>
            <strong>{wanted.length}</strong> wishlist
          </div>
          <div>
            <strong>{state.tracks.length}</strong> imported tracks
          </div>
        </div>
      </aside>

      <main className="main">
        <div className="workspace">
          <header className="topbar">
            <div>
              <h2>{currentTitle.title}</h2>
              {activeView === "collection" ? (
                <p>
                  You&apos;ve collected <CountUpNumber value={owned.length} /> records.
                </p>
              ) : currentTitle.copy ? (
                <p>{currentTitle.copy}</p>
              ) : null}
            </div>
            <div className="toolbar">
              <button className="text-button" type="button" onClick={() => setActiveView("import")}>
                <Upload size={16} />
                Import
              </button>
              <button className="primary-button" type="button" onClick={() => setActiveView("want")}>
                <ShoppingBag size={16} />
                Wishlist
              </button>
            </div>
          </header>

          <div className="content-stack">
            {activeView === "discover" && (
              <DiscoverView
                albums={visibleDiscoverFeed}
                totalCount={discoverFeed.length}
                hasMore={visibleDiscoverCount < discoverFeed.length || hasMoreDiscovery}
                hasPersonalized={personalized.length > 0}
                discoveryStatus={discoveryStatus}
                isLoadingMore={isLoadingMoreDiscovery}
                onRefresh={refreshDiscovery}
                onImportClick={() => setActiveView("import")}
                onSpotlight={() => openSpotlight(discoverFeed[0], discoverFeed)}
                onLoadMore={loadMoreDiscover}
                onStatus={setAlbumStatus}
                onOpenAlbum={openSpotlight}
              />
            )}
            {activeView === "want" && (
              <WantView albums={wanted} onStatus={setAlbumStatus} onOpenAlbum={openSpotlight} />
            )}
            {activeView === "collection" && (
              <CollectionView owned={owned} dismissed={dismissed} onStatus={setAlbumStatus} onOpenAlbum={openSpotlight} />
            )}
            {activeView === "import" && (
              <ImportView
                isImporting={isImporting}
                importMessage={importMessage}
                imports={state.imports}
                onImport={importFiles}
              />
            )}
            {activeView === "search" && (
              <SearchView onStatus={setAlbumStatus} onOpenAlbum={openSpotlight} />
            )}
          </div>
        </div>
      </main>
      {spotlightAlbum && (
        <SpotlightOverlay
          album={spotlightAlbum}
          details={spotlightDetails}
          isLoading={isSpotlightLoading}
          error={spotlightError}
          canGoPrevious={previousSpotlightIndex(spotlightQueue, spotlightAlbum.id) >= 0}
          onClose={() => setSpotlightAlbum(null)}
          onStatus={(album, status) => {
            setAlbumStatus(album, status);
            advanceSpotlight(album.id);
          }}
          onDismiss={(album) => {
            setAlbumStatus(album, "dismissed");
            advanceSpotlight(album.id);
          }}
          onPrevious={() => retreatSpotlight(spotlightAlbum.id)}
          onNext={() => advanceSpotlight(spotlightAlbum.id)}
        />
      )}
    </div>
  );

  function openSpotlight(album: StoredAlbum | undefined, queue: StoredAlbum[] = discoverFeed) {
    if (!album) return;
    setSpotlightQueue(queue.length ? queue : [album]);
    setSpotlightAlbum(album);
  }

  function advanceSpotlight(currentId: string) {
    const nextIndex = nextSpotlightIndex(spotlightQueue, currentId);
    if (nextIndex < 0 || spotlightQueue.length <= 1) {
      setSpotlightAlbum(null);
      return;
    }
    setSpotlightAlbum(spotlightQueue[nextIndex]);
  }

  function retreatSpotlight(currentId: string) {
    const previousIndex = previousSpotlightIndex(spotlightQueue, currentId);
    if (previousIndex < 0 || spotlightQueue.length <= 1) {
      return;
    }
    setSpotlightAlbum(spotlightQueue[previousIndex]);
  }
}

function DiscoverView({
  albums,
  totalCount,
  hasMore,
  hasPersonalized,
  discoveryStatus,
  isLoadingMore,
  onRefresh,
  onImportClick,
  onSpotlight,
  onLoadMore,
  onOpenAlbum,
  onStatus
}: {
  albums: StoredAlbum[];
  totalCount: number;
  hasMore: boolean;
  hasPersonalized: boolean;
  discoveryStatus: string;
  isLoadingMore: boolean;
  onRefresh: () => void;
  onImportClick: () => void;
  onSpotlight: () => void;
  onLoadMore: () => void | Promise<void>;
  onOpenAlbum: (album: StoredAlbum, queue: StoredAlbum[]) => void;
  onStatus: (album: StoredAlbum, status: AlbumStatus | undefined) => void;
}) {
  return (
    <>
      {!hasPersonalized && <ImportCta onImportClick={onImportClick} />}
      <div className="feed-toolbar">
        {discoveryStatus ? <p className="notice">{discoveryStatus}</p> : <span />}
        <div className="toolbar">
          <button
            className="icon-button"
            type="button"
            onClick={onSpotlight}
            title="Open spotlight"
            aria-label="Open spotlight"
            disabled={totalCount === 0}
          >
            <Sparkles size={15} />
          </button>
          <button className="text-button" type="button" onClick={onRefresh}>
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>
      </div>
      <AlbumGrid albums={albums} onStatus={onStatus} onOpenAlbum={onOpenAlbum} empty="No records loaded." />
      {hasMore && (
        <div className="feed-sentinel">
          <button className="text-button" type="button" onClick={onLoadMore} disabled={isLoadingMore}>
            {isLoadingMore ? "Loading..." : "Show more"}
          </button>
        </div>
      )}
    </>
  );
}

function ImportCta({ onImportClick }: { onImportClick: () => void }) {
  return (
    <section className="import-cta">
      <div>
        <h3>Import Spotify data for personal picks</h3>
        <p>
          Add official Spotify JSON archives or Exportify CSV/ZIP files. Imports stay local and unlock
          recommendation tags from your own listening.
        </p>
      </div>
      <button className="primary-button" type="button" onClick={onImportClick}>
        <Upload size={16} />
        Import
      </button>
    </section>
  );
}

function ImportView({
  isImporting,
  importMessage,
  imports,
  onImport
}: {
  isImporting: boolean;
  importMessage: string;
  imports: LibraryState["imports"];
  onImport: (files: FileList | null) => void;
}) {
  return (
    <section className="import-zone">
      <div className="file-picker-wrap">
        <label className="file-picker-button">
          <Upload size={18} />
          Choose files
          <input
            className="visually-hidden"
            type="file"
            multiple
            accept=".json,.csv,.zip,application/json,text/csv,application/zip"
            onChange={(event) => onImport(event.currentTarget.files)}
          />
        </label>
      </div>
      <div className="spotify-steps">
        <h3>Request Spotify data</h3>
        <ol>
          {SPOTIFY_IMPORT_STEPS.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <p>
          <a href="https://community.spotify.com/t5/Your-Library/How-do-I-export-my-playlists/td-p/5517422" target="_blank" rel="noreferrer">
            Spotify Community export answer
          </a>{" "}
          ·{" "}
          <a href="https://support.spotify.com/us/article/understanding-your-data/" target="_blank" rel="noreferrer">
            Spotify data documentation
          </a>
        </p>
      </div>
      {isImporting && <p className="notice">Parsing files...</p>}
      {importMessage && <p className="notice">{importMessage}</p>}
      {imports.length > 0 && (
        <div className="list-table">
          {imports.slice(0, 8).map((item) => (
            <div className="shop-row" key={item.id}>
              <div>
                <h4>{item.fileName}</h4>
                <p>
                  {item.trackCount} tracks, {item.albumCount} albums
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function SearchView({
  onStatus,
  onOpenAlbum
}: {
  onStatus: (album: StoredAlbum, status: AlbumStatus | undefined) => void;
  onOpenAlbum: (album: StoredAlbum, queue: StoredAlbum[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<StoredAlbum[]>([]);
  const [message, setMessage] = useState("");
  const [isSearching, setIsSearching] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!query.trim()) return;
    setIsSearching(true);
    setMessage("Searching Discogs...");
    try {
      const response = await fetchJson<{ results: DiscogsAlbum[] }>("/api/discogs/search", {
        method: "POST",
        body: JSON.stringify({ query })
      });
      setResults(response.results.map((album) => ({ ...toStoredAlbum(album), source: "manual" })));
      setMessage(response.results.length ? "" : "No vinyl matches found.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Search failed.");
    } finally {
      setIsSearching(false);
    }
  }

  return (
    <section className="search-panel">
      <form className="search-form" onSubmit={submit}>
        <input
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder="Search artist, album, or both"
          aria-label="Search Discogs"
        />
        <button className="primary-button" type="submit" disabled={isSearching}>
          <Search size={16} />
          Search
        </button>
      </form>
      {message && <p className="notice">{message}</p>}
      <div style={{ marginTop: 18 }}>
        <AlbumGrid albums={results} onStatus={onStatus} onOpenAlbum={onOpenAlbum} empty="Search Discogs to add records manually." />
      </div>
    </section>
  );
}

function WantView({
  albums,
  onStatus,
  onOpenAlbum
}: {
  albums: StoredAlbum[];
  onStatus: (album: StoredAlbum, status: AlbumStatus | undefined) => void;
  onOpenAlbum: (album: StoredAlbum, queue: StoredAlbum[]) => void;
}) {
  if (albums.length === 0) {
    return <EmptyState text="No wishlist albums yet. Add records from Discover or Search before your next shop visit." />;
  }

  return (
    <AlbumGrid
      albums={albums}
      mode="wishlist"
      onStatus={onStatus}
      onOpenAlbum={onOpenAlbum}
      empty="No wishlist albums yet."
    />
  );
}

function CollectionView({
  owned,
  dismissed,
  onStatus,
  onOpenAlbum
}: {
  owned: StoredAlbum[];
  dismissed: StoredAlbum[];
  onStatus: (album: StoredAlbum, status: AlbumStatus | undefined) => void;
  onOpenAlbum: (album: StoredAlbum, queue: StoredAlbum[]) => void;
}) {
  const [showDismissed, setShowDismissed] = useState(false);

  return (
    <section className="collection-view">
      <AlbumGrid
        albums={owned}
        mode="collection"
        onStatus={onStatus}
        onOpenAlbum={onOpenAlbum}
        empty="Mark albums as owned from Discover or Search."
      />
      <div className="collection-actions">
        {dismissed.length > 0 && (
          <button className="text-button" type="button" onClick={() => setShowDismissed((value) => !value)}>
            {showDismissed ? "Hide dismissed" : `Dismissed (${dismissed.length})`}
          </button>
        )}
      </div>
      {showDismissed && (
        <div className="dismissed-panel">
          <AlbumGrid
            albums={dismissed}
            mode="dismissed"
            onStatus={onStatus}
            onOpenAlbum={onOpenAlbum}
            empty="No dismissed albums."
          />
        </div>
      )}
    </section>
  );
}

function AlbumGrid({
  albums,
  mode = "discover",
  onStatus,
  onOpenAlbum,
  empty
}: {
  albums: StoredAlbum[];
  mode?: "discover" | "wishlist" | "collection" | "dismissed";
  onStatus: (album: StoredAlbum, status: AlbumStatus | undefined) => void;
  onOpenAlbum: (album: StoredAlbum, queue: StoredAlbum[]) => void;
  empty: string;
}) {
  if (albums.length === 0) return <EmptyState text={empty} />;

  return (
    <div className="album-grid">
      {albums.map((album, index) => (
        <AlbumRow
          key={`${album.id}-${album.status ?? "none"}-${index}`}
          album={album}
          mode={mode}
          priority={index < 3}
          onStatus={onStatus}
          onOpen={() => onOpenAlbum(album, albums)}
        />
      ))}
    </div>
  );
}

function AlbumRow({
  album,
  mode,
  priority,
  onStatus,
  onOpen
}: {
  album: StoredAlbum;
  mode: "discover" | "wishlist" | "collection" | "dismissed";
  priority: boolean;
  onStatus: (album: StoredAlbum, status: AlbumStatus | undefined) => void;
  onOpen: () => void;
}) {
  const amazonUrl = amazonVinylSearchUrl(album, process.env.NEXT_PUBLIC_AMAZON_ASSOCIATE_TAG);

  return (
    <article className="album-row" onClick={onOpen}>
      {album.image ? (
        <Image
          className="album-art"
          src={album.image}
          alt={`${album.title} cover`}
          width={520}
          height={520}
          priority={priority}
        />
      ) : (
        <div className="album-fallback" aria-hidden="true">
          VINYL
        </div>
      )}
      <div className="album-meta">
        <div>
          <h4 className="album-title">{album.title}</h4>
          <p className="album-artist">
            {album.artist}
            {album.year ? ` · ${album.year}` : ""}
          </p>
        </div>
        <div className="reason-list">
          {visibleAlbumTags(album).map((tag) => (
            <span className={`pill ${tag === "Wishlist" ? "want" : tag === "Already own" ? "owned" : ""}`} key={tag}>
              {tag}
            </span>
          ))}
        </div>
        <div className="album-actions">
          {mode === "wishlist" ? (
            <>
              <a
                className="text-button"
                href={amazonUrl}
                target="_blank"
                rel="noreferrer"
                onClick={(event) => event.stopPropagation()}
                title="Search Amazon for this record"
              >
                <ShoppingBag size={14} />
                Buy
              </a>
              <button className="text-button" type="button" onClick={(event) => {
                event.stopPropagation();
                onStatus(album, "owned");
              }} title="Move to already own">
                <Check size={14} />
                Bought
              </button>
              <button className="icon-button" type="button" onClick={(event) => {
                event.stopPropagation();
                onStatus(album, undefined);
              }} title="Remove from wishlist" aria-label="Remove from wishlist">
                <X size={14} />
              </button>
            </>
          ) : mode === "dismissed" ? (
            <button className="text-button" type="button" onClick={(event) => {
              event.stopPropagation();
              onStatus(album, undefined);
            }} title="Restore to Discover and Search">
              <RefreshCw size={14} />
              Restore
            </button>
          ) : (
            <>
              <button className="text-button" type="button" onClick={(event) => {
                event.stopPropagation();
                onStatus(album, "want");
              }} title="Add to wishlist">
                <Plus size={14} />
                Wishlist
              </button>
              <button className="text-button" type="button" onClick={(event) => {
                event.stopPropagation();
                onStatus(album, "owned");
              }} title="Mark already own">
                <Check size={14} />
                Own
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}

function SpotlightOverlay({
  album,
  details,
  isLoading,
  error,
  canGoPrevious,
  onClose,
  onStatus,
  onDismiss,
  onPrevious,
  onNext
}: {
  album: StoredAlbum;
  details: AlbumDetails | null;
  isLoading: boolean;
  error: string;
  canGoPrevious: boolean;
  onClose: () => void;
  onStatus: (album: StoredAlbum, status: AlbumStatus) => void;
  onDismiss: (album: StoredAlbum) => void;
  onPrevious: () => void;
  onNext: () => void;
}) {
  const display = details ?? {
    id: album.id,
    artist: album.artist,
    title: album.title,
    year: album.year,
    image: album.image,
    discogsUrl: album.discogsUrl,
    genres: [],
    styles: [],
    formats: [],
    tracklist: []
  };
  const chips = [
    ...visibleAlbumTags(album),
    ...(display.label ? [display.label] : []),
    ...(display.formats.length ? [display.formats.slice(0, 2).join(" / ")] : [])
  ].slice(0, 5);
  const showTracklistGhost = shouldShowTracklistGhost(isLoading, display.tracklist.length);
  const detailLine = albumDetailLine(display);
  const discogsUrl = safeDiscogsUrl(display.discogsUrl);

  return (
    <div className="spotlight-backdrop">
      {canGoPrevious ? (
        <button className="spotlight-nav spotlight-prev" type="button" onClick={onPrevious} aria-label="Previous album">
          <ChevronLeft size={22} />
        </button>
      ) : (
        <span />
      )}
      <section className="spotlight-panel" role="dialog" aria-modal="true" aria-label={`${album.title} details`}>
        <button className="icon-button spotlight-close" type="button" onClick={onClose} aria-label="Close spotlight">
          <X size={17} />
        </button>
        <div className="spotlight-cover">
          {display.image ? (
            <Image
              src={display.image}
              alt={`${display.title} cover`}
              width={760}
              height={760}
              priority
            />
          ) : (
            <div className="album-fallback">VINYL</div>
          )}
        </div>
        <div className="spotlight-info">
          <div>
            <div className="reason-list">
              {chips.map((chip) => (
                <span className="pill" key={chip}>
                  {chip}
                </span>
              ))}
            </div>
            <h3>{display.title}</h3>
            <p className="spotlight-artist">
              {display.artist}
              {display.year ? ` · ${display.year}` : ""}
            </p>
            {detailLine && <p className="spotlight-copy">{detailLine}</p>}
          </div>

          <div className="spotlight-actions">
            <button className="primary-button" type="button" onClick={() => onStatus(album, "want")}>
              <Plus size={16} />
              Wishlist
            </button>
            <button className="text-button" type="button" onClick={() => onStatus(album, "owned")}>
              <Check size={16} />
              Own
            </button>
          </div>

          <div className="tracklist" aria-busy={isLoading}>
            <div className="tracklist-header">
              <h4>Tracklist</h4>
              {discogsUrl && (
                <a href={discogsUrl} target="_blank" rel="noreferrer">
                  Discogs
                </a>
              )}
            </div>
            {error && <p className="notice">{error}</p>}
            {showTracklistGhost ? (
              <TracklistGhost />
            ) : display.tracklist.length > 0 ? (
              <ol>
                {display.tracklist.map((track, index) => (
                  <li key={`${track.position}-${track.title}-${index}`}>
                    <span>{track.position || index + 1}</span>
                    <strong>{track.title}</strong>
                    {track.duration && <em>{track.duration}</em>}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted">Tracklist unavailable for this release.</p>
            )}
          </div>
          <button className="spotlight-remove-action" type="button" onClick={() => onDismiss(album)}>
            Remove from Discover
          </button>
        </div>
      </section>
      <button className="spotlight-nav spotlight-next" type="button" onClick={onNext} aria-label="Next album">
        <ChevronRight size={22} />
      </button>
    </div>
  );
}

function TracklistGhost() {
  return (
    <div className="tracklist-ghost" aria-label="Loading tracklist">
      {Array.from({ length: 8 }).map((_, index) => (
        <div className="tracklist-ghost-row" key={index}>
          <span />
          <strong />
        </div>
      ))}
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return <div className="empty-state muted">{text}</div>;
}

function CountUpNumber({ value }: { value: number }) {
  const [displayValue, setDisplayValue] = useState(value);
  const previousValue = useRef(value);

  useEffect(() => {
    const start = previousValue.current;
    const end = value;
    previousValue.current = value;

    if (start === end) {
      setDisplayValue(end);
      return;
    }

    const duration = 520;
    const startedAt = performance.now();
    let frameId = 0;

    function tick(now: number) {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(Math.round(start + (end - start) * eased));
      if (progress < 1) frameId = requestAnimationFrame(tick);
    }

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [value]);

  return <strong className="count-up">{displayValue}</strong>;
}

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${APP_BASE_PATH}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {})
    }
  });
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) {
    throw new Error(data.error || "Request failed.");
  }
  return data;
}

async function fetchDiscoveryPage(page: number): Promise<{ trending: StoredAlbum[]; classics: StoredAlbum[] }> {
  const [trendingResponse, classicsResponse] = await Promise.all([
    fetchJson<{ results: DiscogsAlbum[] }>(`/api/discogs/trending?limit=${DISCOVERY_PAGE_SIZE}&page=${page}`),
    fetchJson<{ results: DiscogsAlbum[] }>(`/api/discogs/classics?limit=${DISCOVERY_PAGE_SIZE}&page=${page}`)
  ]);

  return {
    trending: trendingResponse.results.map(toStoredAlbum),
    classics: classicsResponse.results.map(toStoredAlbum)
  };
}

function toStoredAlbum(album: DiscogsAlbum): StoredAlbum {
  return {
    id: album.id,
    artist: album.artist,
    title: album.title,
    image: album.image,
    year: album.year,
    discogsUrl: album.discogsUrl,
    discogsReleaseId: album.discogsReleaseId,
    source: album.source,
    score: album.score,
    reasons: album.reasons
  };
}

function viewTitle(view: View) {
  switch (view) {
    case "want":
      return {
        title: "Wishlist",
        copy: "Your short list for the shop floor. Move records to owned as you buy them."
      };
    case "collection":
      return {
        title: "Collection",
        copy: ""
      };
    case "import":
      return {
        title: "Spotify metadata",
        copy: "Import playlist, library, and listening-history files without connecting a Spotify account."
      };
    case "search":
      return {
        title: "Discogs search",
        copy: "Find a record directly and add it to the shelf or your wishlist."
      };
    case "discover":
    default:
      return {
        title: "Discover",
        copy: "Personal picks from imported Spotify data, plus trending and all-time vinyl from Discogs."
      };
  }
}

function asView(value: string): View {
  return views.some((view) => view.id === value) ? (value as View) : "discover";
}

function withSourceTag(album: StoredAlbum, tag: string): StoredAlbum {
  const reasons = album.reasons.filter((reason) => reason !== tag);
  return {
    ...album,
    reasons: [tag, ...reasons].slice(0, 3)
  };
}

function mergeDiscoverFeed(albums: StoredAlbum[]): StoredAlbum[] {
  const seen = new Set<string>();
  const merged: StoredAlbum[] = [];

  for (const album of albums) {
    const key = `${album.artist.toLowerCase()}::${album.title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(album);
  }

  return merged;
}

function appendUniqueAlbums(current: StoredAlbum[], incoming: StoredAlbum[]): StoredAlbum[] {
  const seen = new Set(current.map((album) => `${album.artist.toLowerCase()}::${album.title.toLowerCase()}`));
  const next = [...current];

  for (const album of incoming) {
    const key = `${album.artist.toLowerCase()}::${album.title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(album);
  }

  return next;
}
