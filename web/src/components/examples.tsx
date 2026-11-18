"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import data from "@/data/examples.json";
import { LogoMark } from "./logo";

type Album = { id: string; artist: string | null; title: string; year: number | null; vinyl_versions: number; cover: string | null };
type Pressing = { id: number; country: string | null; year: number | null; label: { name: string; catno: string | null }[]; format: string[] };

const STEPS = [
  { key: "search", title: "search", line: "find any album by artist or title.", build: "rows of records" },
  { key: "barcode", title: "scan a barcode", line: "one barcode in. the album out, with every pressing it could be.", build: "which pressing is it?" },
  { key: "pressing", title: "open a pressing", line: "everything about one copy: where, when, and the tracklist.", build: "a record page" },
] as const;
type Key = (typeof STEPS)[number]["key"];
type Step = (typeof STEPS)[number];

const API = process.env.NEXT_PUBLIC_API_URL ?? "https://api.openvinyl.dev";

type Live = { body: unknown; status: number; ms: number; retryAfter: string | null };

/**
 * Scroll showcase: steps scroll on the left, a pinned panel on the right shows the active step's live
 * response and what it renders into. Each step calls the live API the first time it comes into view.
 */
export function Examples() {
  const [active, setActive] = useState(0);
  const [live, setLive] = useState<Partial<Record<Key, Live>>>({});
  const [loading, setLoading] = useState<Key | null>(null);
  const [error, setError] = useState<Partial<Record<Key, string>>>({});
  const stepRefs = useRef<(HTMLDivElement | null)[]>([]);
  const requested = useRef<Set<Key>>(new Set());
  const [scrolled, setScrolled] = useState(false);

  const request = useCallback(async (key: Key) => {
    requested.current.add(key);
    setLoading(key);
    setError((e) => ({ ...e, [key]: undefined }));
    const started = performance.now();
    try {
      const res = await fetch(API + data[key].request.replace(/^GET /, ""));
      const json = await res.json();
      setLive((l) => ({ ...l, [key]: { body: json, status: res.status, ms: Math.round(performance.now() - started),
                                       retryAfter: res.headers.get("Retry-After") } }));
    } catch {
      setError((e) => ({ ...e, [key]: "couldn't reach the api. try again in a moment." }));
    } finally {
      setLoading(null);
    }
  }, []);

  // The step nearest the middle of the screen is active.
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.index));
        }
      },
      { rootMargin: "-30% 0px -60% 0px" },
    );
    stepRefs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);

  // Nothing loads when the page opens; after the visitor scrolls, each step requests once when active.
  useEffect(() => {
    const onScroll = () => { if (window.scrollY > 40) setScrolled(true); };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    const key = STEPS[active].key;
    if (scrolled && !requested.current.has(key)) void request(key);
  }, [active, scrolled, request]);

  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] md:gap-12">
      <div>
        {STEPS.map((step, i) => (
          <div
            key={step.key}
            ref={(el) => { stepRefs.current[i] = el; }}
            data-index={i}
            className="flex flex-col gap-4 pb-10 md:min-h-[42vh] md:pb-0 md:last:min-h-[30vh]"
          >
            <span className="font-mono text-xs text-faint">0{i + 1} / 0{STEPS.length}</span>
            <h3 className={`font-pixel text-3xl transition-colors duration-300 sm:text-4xl ${i === active ? "text-ink" : "text-faint"}`}>
              {step.title}
            </h3>
            <p className="max-w-sm text-base text-muted">{step.line}</p>
            <RequestLine step={step} live={live[step.key]} loading={loading === step.key}
                         error={error[step.key]} onRequest={() => request(step.key)} />
            <div className="md:hidden">
              <Panel step={step} live={live[step.key]} />
            </div>
          </div>
        ))}
      </div>
      <div className="hidden md:block">
        <div className="sticky top-24">
          <div key={STEPS[active].key} className="w-full motion-safe:animate-[fadein_300ms_ease-out]">
            <Panel step={STEPS[active]} live={live[STEPS[active].key]} />
          </div>
        </div>
      </div>
    </div>
  );
}

function RequestLine({ step, live, loading, error, onRequest }: {
  step: Step; live?: Live; loading: boolean; error?: string; onRequest: () => void;
}) {
  return (
    <div className="card grid">
      <div className="flex items-center gap-3 px-4 py-2.5">
        <code className="min-w-0 flex-1 [overflow-wrap:anywhere] font-mono text-[13px] text-ink">{data[step.key].request}</code>
        <button onClick={onRequest} disabled={loading}
                className="shrink-0 rounded-md border border-line px-3 py-1 font-mono text-xs text-ink transition hover:border-faint">
          {loading ? "…" : "request"}
        </button>
      </div>
      {(error || live) && (
        <div className="border-t border-line px-4 py-1.5 font-mono text-[11px] text-faint">
          {error ? <span className="text-warn">{error}</span>
            : live!.status === 429 ? <span className="text-warn">rate limit reached. try again in {live!.retryAfter ?? "a few"}s.</span>
            : <span><span className={live!.status < 300 ? "text-good" : "text-warn"}>{live!.status}</span> · {live!.ms} ms</span>}
        </div>
      )}
    </div>
  );
}

function Panel({ step, live }: { step: Step; live?: Live }) {
  const body = (live?.body ?? null) as Record<string, unknown> | null;
  const usable = body && live?.status !== 429;
  return (
    <div className="card overflow-hidden">
      <div className="border-b border-line px-4 py-3 font-mono text-[13px] text-muted">
        → <span className="text-ink">{step.build}</span>
      </div>
      <div className="min-h-[220px] p-4">
        {usable ? <Rendered kind={step.key} body={body} />
          : <p className="font-mono text-[13px] text-faint">{live ? "" : "scroll, or press request, to call the live api."}</p>}
      </div>
      <details className="border-t border-line">
        <summary className="cursor-pointer px-4 py-2.5 font-mono text-[12px] text-muted hover:text-ink">json</summary>
        <pre className="max-h-[260px] overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] px-4 pb-4 font-mono text-[12px] leading-relaxed text-muted">
          {body ? JSON.stringify(body, null, 2) : ""}
        </pre>
      </details>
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
