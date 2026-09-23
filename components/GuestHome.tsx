"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Disc3, Heart, Plus, Search } from "lucide-react";
import GuestAlbum from "@/components/GuestAlbum";
import { Cover } from "@/components/RecordCard";
import PeopleList, { type Person } from "@/components/PeopleList";
import { apiRequest } from "@/lib/library-client";
import { rememberPendingAdd } from "@/lib/pending-add";
import { discogsLink, spotifyLink, type CatalogRecord } from "@/lib/library";
export default function GuestHome() {
  const router = useRouter();
  const [selected, setSelected] = useState<CatalogRecord | null>(null);
  const [records, setRecords] = useState<CatalogRecord[]>([]),
    [people, setPeople] = useState<Person[]>([]),
    [text, setText] = useState(""),
    [query, setQuery] = useState(""),
    [page, setPage] = useState(1),
    [busy, setBusy] = useState(true),
    [hasMore, setHasMore] = useState(false),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void apiRequest<{ records: CatalogRecord[]; hasMore?: boolean }>(
      "/api/explore",
      { query, page },
      "POST",
      controller.signal,
    )
      .then((value) => {
        setRecords((old) =>
          page === 1
            ? value.records
            : [
                ...old,
                ...value.records.filter((r) => !old.some((o) => o.id === r.id)),
              ],
        );
        setHasMore(!!value.hasMore);
        setError("");
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [query, page, retry]);
  useEffect(() => {
    const controller = new AbortController();
    void apiRequest<{ people: Person[] }>(
      "/api/social?kind=people",
      undefined,
      "GET",
      controller.signal,
    )
      .then((r) => setPeople(r.people.slice(0, 6)))
      .catch(() => {});
    return () => controller.abort();
  }, []);
  function add(catalog: CatalogRecord, action: "owned" | "wanted") {
    try {
      rememberPendingAdd(catalog, action);
      router.push(
        `/signin?signup=1&next=${encodeURIComponent(action === "wanted" ? "/?view=wishlist" : "/")}`,
      );
    } catch {
      setError("Allow browser storage to carry this album through signup.");
    }
  }
  return (
    <div className="guest-shell">
      <header className="guest-header">
        <Link href="/" className="brand">
          <Disc3 size={23} />
          <span>VINYL DESTINATION</span>
        </Link>
        <div>
          <Link href="/signin" className="text-button">
            Sign in
          </Link>
          <Link className="button primary" href="/signin?signup=1">
            Join
          </Link>
        </div>
      </header>
      <main className="guest-main">
        <div className="guest-heading">
          <div>
            <span className="eyebrow">VINYL DESTINATION</span>
            <h1>Discover</h1>
          </div>
          <p>Browse records and collections.</p>
        </div>
        <form
          className="catalog-search guest-search"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim() === query && page === 1) return;
            setQuery(text.trim());
            setPage(1);
            setRecords([]);
            setBusy(true);
          }}
        >
          <Search size={18} />
          <label className="sr-only" htmlFor="guest-search">
            Search albums or artists
          </label>
          <input
            id="guest-search"
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={200}
            placeholder="Album, artist, or barcode"
          />
          <button className="button primary">Search</button>
        </form>
        {people.length > 0 && !query && (
          <section className="guest-people">
            <h2>Collections</h2>
            <PeopleList people={people} />
          </section>
        )}
        <div className="section-heading">
          <h2>{query ? `Results for “${query}”` : "Popular on Discogs"}</h2>
          {query && (
            <button
              className="text-button"
              onClick={() => {
                setText("");
                setQuery("");
                setPage(1);
                setRecords([]);
                setBusy(true);
              }}
            >
              Clear search
            </button>
          )}
        </div>
        {error && (
          <p className="inline-error" role="alert">
            {error}{" "}
            <button
              className="text-button"
              onClick={() => {
                setBusy(true);
                setRetry(retry + 1);
              }}
            >
              Try again
            </button>
          </p>
        )}
        <div className="record-grid guest-record-grid">
          {records.map((r, i) => (
            <article className="record-card" key={r.id}>
              <button
                className="record-open"
                onClick={() => setSelected(r)}
                aria-label={`Open ${r.title} by ${r.artist}`}
              >
                <Cover record={r} priority={i < 4} />
                <h2 className="record-title">{r.title}</h2>
              </button>
              <p className="record-artist">{r.artist}</p>
              <div className="social-record-actions">
                <button
                  className="button primary"
                  onClick={() => add(r, "wanted")}
                  aria-label={`Wishlist ${r.title}`}
                >
                  <Heart size={14} />
                  Wishlist
                </button>
                <button
                  className="button"
                  onClick={() => add(r, "owned")}
                  aria-label={`Add ${r.title} to collection`}
                >
                  <Plus size={17} />
                </button>
              </div>
              <a
                className="spotify-link"
                href={spotifyLink(r)}
                target="_blank"
                rel="noreferrer"
              >
                Listen on Spotify ↗
              </a>
              {discogsLink(r) && (
                <a
                  className="source-link"
                  href={discogsLink(r)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Data provided by Discogs ↗
                </a>
              )}
            </article>
          ))}
        </div>
        {busy && (
          <div className="empty-state" role="status">
            Loading records…
          </div>
        )}
        {!busy && !error && !records.length && (
          <div className="empty-state">No records found.</div>
        )}
        {hasMore && !busy && !error && (
          <div className="load-more">
            <button
              className="button"
              onClick={() => {
                setPage(page + 1);
                setBusy(true);
              }}
            >
              More records
            </button>
          </div>
        )}
      </main>
      {selected && (
        <GuestAlbum
          catalog={selected}
          onClose={() => setSelected(null)}
          onAdd={(catalog, action) => {
            setSelected(null);
            add(catalog, action);
          }}
        />
      )}
      <footer className="social-footer">
        <span>VINYL DESTINATION</span>
        <span>
          Data provided by{" "}
          <a href="https://www.discogs.com/" target="_blank" rel="noreferrer">
            Discogs ↗
          </a>{" "}
          · Alternate artwork:{" "}
          <a
            href="https://coverartarchive.org/"
            target="_blank"
            rel="noreferrer"
          >
            Cover Art Archive ↗
          </a>
        </span>
      </footer>
    </div>
  );
}
