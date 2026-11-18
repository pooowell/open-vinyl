"use client";

import { useState } from "react";
import data from "@/data/examples.json";
import { LogoMark } from "./logo";

type Album = { id: string; artist: string | null; title: string; year: number | null; vinyl_versions: number; cover: string | null };
type Pressing = { id: number; country: string | null; year: number | null; label: { name: string; catno: string | null }[]; format: string[] };

const EXAMPLES = [
  { key: "search", label: "search", build: "rows of records" },
  { key: "barcode", label: "barcode", build: "which pressing is it?" },
  { key: "pressing", label: "pressing", build: "a record page" },
] as const;
type Key = (typeof EXAMPLES)[number]["key"];

const API = process.env.NEXT_PUBLIC_API_URL ?? "https://api.openvinyl.dev";

type Live = { body: unknown; status: number; ms: number; retryAfter: string | null };

/** Live API requests next to what an app can render from the response. */
export function Examples() {
  const [active, setActive] = useState<Key>("search");
  const [live, setLive] = useState<Partial<Record<Key, Live>>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ex = data[active];
  const meta = EXAMPLES.find((e) => e.key === active)!;
  const current = live[active];
  const body = (current?.body ?? null) as Record<string, unknown> | null;

  async function request() {
    setLoading(true);
    setError(null);
    const started = performance.now();
    try {
      const res = await fetch(API + ex.request.replace(/^GET /, ""));
      const json = await res.json();
      setLive((l) => ({ ...l, [active]: { body: json, status: res.status, ms: Math.round(performance.now() - started),
                                          retryAfter: res.headers.get("Retry-After") } }));
    } catch {
      setError("couldn't reach the api. try again in a moment.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid gap-4">
      <div role="tablist" aria-label="Example" className="flex gap-1">
        {EXAMPLES.map((e) => (
          <button
            key={e.key}
            role="tab"
            aria-selected={e.key === active}
            onClick={() => { setActive(e.key); setError(null); }}
            className={`rounded-md px-3 py-1.5 font-mono text-sm transition ${
              e.key === active ? "bg-ink text-bg" : "text-muted hover:text-ink"
            }`}
          >
            {e.label}
          </button>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="card flex min-w-0 flex-col">
          <div className="flex items-center gap-3 border-b border-line px-4 py-2.5">
            <code className="min-w-0 flex-1 [overflow-wrap:anywhere] font-mono text-[13px] text-ink">{ex.request}</code>
            <button
              onClick={request}
              disabled={loading}
              className="shrink-0 rounded-md border border-line px-3 py-1 font-mono text-xs text-ink transition hover:border-faint"
            >
              {loading ? "…" : "request"}
            </button>
          </div>
          {(error || current) && (
            <div className="border-b border-line px-4 py-1.5 font-mono text-[11px] text-faint">
              {error ? <span className="text-warn">{error}</span>
                : current!.status === 429 ? <span className="text-warn">rate limit reached. try again in {current!.retryAfter ?? "a few"}s.</span>
                : <span><span className={current!.status < 300 ? "text-good" : "text-warn"}>{current!.status}</span> · {current!.ms} ms</span>}
            </div>
          )}
          <pre className="max-h-[420px] min-h-[220px] flex-1 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] p-4 font-mono text-[12px] leading-relaxed text-muted">
            {body ? JSON.stringify(body, null, 2) : <span className="text-faint">press request to call the live api.</span>}
          </pre>
        </div>
        <div className="card min-w-0">
          <div className="border-b border-line px-4 py-3 font-mono text-[13px] text-muted">
            → <span className="text-ink">{meta.build}</span>
          </div>
          <div className="p-4">
            {body && current?.status !== 429 ? <Rendered kind={active} body={body} />
              : <p className="font-mono text-[13px] text-faint">the response renders here.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

function Rendered({ kind, body }: { kind: Key; body: Record<string, unknown> }) {
  const empty = <p className="font-mono text-[13px] text-faint">nothing came back for this request.</p>;
  if ("detail" in body) return <p className="font-mono text-[13px] text-warn">{String(body.detail)}</p>;
  if (kind === "search") {
    const albums = (body.albums ?? []) as Album[];
    return albums.length ? <Rows albums={albums} /> : empty;
  }
  if (kind === "barcode") {
    const album = ((body.albums ?? []) as (Album & { pressings: { matched: number; items: Pressing[] } })[])[0];
    return album ? <WhichPressing album={album} /> : empty;
  }
  return body.title ? <RecordPage p={body as unknown as RecordData} /> : empty;
}

function Cover({ src, alt, size }: { src: string | null; alt: string; size: string }) {
  return src ? (
    // Cover Art Archive thumbnails are linked, not stored.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} loading="lazy" className={`${size} shrink-0 rounded bg-sunken object-cover`} />
  ) : (
    <div className={`${size} grid shrink-0 place-items-center rounded bg-sunken text-faint`}>
      <LogoMark className="h-1/2 w-1/2" />
    </div>
  );
}

function Rows({ albums }: { albums: Album[] }) {
  return (
    <ul className="grid gap-3">
      {albums.map((a) => (
        <li key={a.id} className="flex items-center gap-3">
          <Cover src={a.cover} alt={a.title} size="h-12 w-12" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] text-ink">{a.title}</p>
            <p className="truncate text-[13px] text-muted">{[a.artist, a.year].filter(Boolean).join(" · ")}</p>
          </div>
          <span className="shrink-0 font-mono text-[12px] text-faint">{a.vinyl_versions} pressings</span>
        </li>
      ))}
    </ul>
  );
}

function WhichPressing({ album }: { album: Album & { pressings: { matched: number; items: Pressing[] } } }) {
  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-4">
        <Cover src={album.cover} alt={album.title} size="h-20 w-20" />
        <div className="min-w-0">
          <p className="text-[15px] text-ink">{album.title}</p>
          <p className="text-[13px] text-muted">{album.artist} · {album.year}</p>
          <p className="mt-1 font-mono text-[12px] text-faint">this barcode is on {album.pressings.matched} pressings</p>
        </div>
      </div>
      <ul className="grid divide-y divide-line rounded-md border border-line">
        {album.pressings.items.map((p) => (
          <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-3 py-2">
            <span className="text-[13px] text-ink">{[p.country, p.year ?? "undated"].filter(Boolean).join(" ")}</span>
            <span className="font-mono text-[12px] text-muted">{p.label[0] ? `${p.label[0].name} ${p.label[0].catno ?? ""}` : ""}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

type RecordData = {
  title: string;
  artist: string | null;
  country: string | null;
  released: string | null;
  album?: { cover: string | null };
  tracklist?: { position: string; title: string; duration: string | null }[];
};

function RecordPage({ p }: { p: RecordData }) {
  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-4">
        <Cover src={p.album?.cover ?? null} alt={p.title} size="h-20 w-20" />
        <div className="min-w-0">
          <p className="text-[15px] text-ink">{p.title}</p>
          <p className="text-[13px] text-muted">{p.artist}</p>
          <p className="mt-1 font-mono text-[12px] text-faint">
            {[p.country, p.released].filter(Boolean).join(" · ")}
          </p>
        </div>
      </div>
      <ol className="grid gap-1">
        {(p.tracklist ?? []).map((t) => (
          <li key={`${t.position}-${t.title}`} className="flex gap-3 text-[13px]">
            <span className="w-6 shrink-0 font-mono text-faint">{t.position}</span>
            <span className="min-w-0 flex-1 truncate text-ink">{t.title}</span>
            <span className="shrink-0 font-mono text-faint">{t.duration}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
