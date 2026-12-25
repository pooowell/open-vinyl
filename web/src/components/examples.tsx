"use client";

import { useState } from "react";
import data from "@/data/examples.json";
import { LogoMark } from "./logo";
import { RequestText } from "./request-text";

type Album = {
  id: string;
  artist: string | null;
  title: string;
  year: number | null;
  vinyl_versions: number;
  cover: string | null;
};

type Pressing = {
  id: number;
  country: string | null;
  year: number | null;
  label: { name: string; catno: string | null }[];
  format: string[];
};

type RecordData = {
  title: string;
  artist: string | null;
  country: string | null;
  released: string | null;
  album?: { cover: string | null };
  tracklist?: { position: string; title: string; duration: string | null }[];
};

const STEPS = [
  { key: "search", title: "Search", line: "Find any album by artist or title.", build: "rows of records" },
  { key: "barcode", title: "Scan a barcode", line: "Scan a barcode, get the album and its pressings.", build: "which pressing is it?" },
  { key: "pressing", title: "Open a pressing", line: "One copy, down to the tracklist.", build: "a record page" },
] as const;

type Key = (typeof STEPS)[number]["key"];
type Step = (typeof STEPS)[number];

/** Static, zero-animation real API response examples with expandable JSON. */
export function Examples() {
  return (
    <div className="grid grid-cols-1 gap-6">
      {STEPS.map((step, i) => (
        <div
          key={step.key}
          className="panel grid grid-cols-1 items-start gap-8 p-6 sm:p-8 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] md:items-center md:gap-12"
        >
          <div className="grid min-w-0 grid-cols-1 gap-3">
            <span className="font-mono text-xs text-faint">0{i + 1} / 0{STEPS.length}</span>
            <h3 className="headline text-2xl sm:text-3xl">{step.title}</h3>
            <p className="text-sm leading-relaxed text-secondary sm:text-base">{step.line}</p>
            <div className="mt-1 rounded-lg border border-line bg-background px-3.5 py-2.5">
              <RequestText text={data[step.key].request} />
            </div>
          </div>
          <ResponsePanel step={step} />
        </div>
      ))}
    </div>
  );
}

function ResponsePanel({ step }: { step: Step }) {
  const [open, setOpen] = useState(false);
  const body = data[step.key].response as unknown as Record<string, unknown>;

  return (
    <div className="min-w-0 overflow-hidden rounded-xl border border-line bg-background">
      <div className="border-b border-line px-4 py-3 font-mono text-xs text-secondary sm:px-5">
        → <span className="text-foreground">{step.build}</span>
      </div>
      <div className="p-4 sm:p-5">
        <Rendered kind={step.key} body={body} />
      </div>
      <div className="border-t border-line">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex w-full items-center gap-2 px-4 py-3 font-mono text-xs text-secondary transition-colors hover:text-foreground sm:px-5"
        >
          <span>{open ? "▾" : "▸"}</span> json
        </button>
        {open && (
          <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] px-4 pb-4 font-mono text-xs leading-relaxed text-secondary sm:px-5">
            {JSON.stringify(body, null, 2)}
          </pre>
        )}
      </div>
    </div>
  );
}

function Rendered({ kind, body }: { kind: Key; body: Record<string, unknown> }) {
  const empty = <p className="font-mono text-xs text-faint">nothing came back for this request.</p>;
  if ("detail" in body) return <p className="font-mono text-xs text-secondary">{String(body.detail)}</p>;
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
    <img src={src} alt={alt} className={`${size} shrink-0 rounded-md bg-raised object-cover`} />
  ) : (
    <div className={`${size} grid shrink-0 place-items-center rounded-md bg-raised p-2 text-faint`}>
      <LogoMark className="h-full w-full" />
    </div>
  );
}

function Rows({ albums }: { albums: Album[] }) {
  return (
    <ul className="grid grid-cols-1 gap-3.5">
      {albums.slice(0, 4).map((a) => (
        <li key={a.id} className="flex min-w-0 items-center gap-3.5">
          <Cover src={a.cover} alt={a.title} size="h-12 w-12 sm:h-14 sm:w-14" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-foreground sm:text-base">{a.title}</p>
            <p className="truncate text-xs text-secondary sm:text-sm">
              {[a.artist, a.year].filter(Boolean).join(" · ")}
            </p>
          </div>
          <span className="hidden shrink-0 font-mono text-xs text-faint sm:inline">
            {a.vinyl_versions} pressings
          </span>
        </li>
      ))}
    </ul>
  );
}

function WhichPressing({ album }: { album: Album & { pressings: { matched: number; items: Pressing[] } } }) {
  return (
    <div className="grid min-w-0 gap-4">
      <div className="flex min-w-0 items-center gap-4">
        <Cover src={album.cover} alt={album.title} size="h-16 w-16 sm:h-20 sm:w-20" />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-foreground sm:text-base">{album.title}</p>
          <p className="truncate text-xs text-secondary sm:text-sm">
            {album.artist} · {album.year}
          </p>
          <p className="mt-1 font-mono text-xs text-faint">
            {album.pressings.matched} pressings matched
          </p>
        </div>
      </div>
      <ul className="grid min-w-0 divide-y divide-line rounded-lg border border-line">
        {album.pressings.items.slice(0, 4).map((p) => (
          <li
            key={p.id}
            className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-3 py-2"
          >
            <span className="text-xs text-foreground sm:text-sm">
              {[p.country, p.year ?? "undated"].filter(Boolean).join(" ")}
            </span>
            <span className="max-w-full truncate font-mono text-xs text-secondary">
              {p.label[0] ? `${p.label[0].name} ${p.label[0].catno ?? ""}` : ""}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RecordPage({ p }: { p: RecordData }) {
  return (
    <div className="grid min-w-0 gap-4">
      <div className="flex min-w-0 items-center gap-4">
        <Cover src={p.album?.cover ?? null} alt={p.title} size="h-16 w-16 sm:h-20 sm:w-20" />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-foreground sm:text-base">{p.title}</p>
          <p className="truncate text-xs text-secondary sm:text-sm">{p.artist}</p>
          <p className="mt-1 font-mono text-xs text-faint">
            {[p.country, p.released].filter(Boolean).join(" · ")}
          </p>
        </div>
      </div>
      <ol className="grid gap-1.5 border-t border-line pt-3">
        {(p.tracklist ?? []).slice(0, 8).map((t) => (
          <li key={`${t.position}-${t.title}`} className="flex min-w-0 gap-3 text-xs sm:text-sm">
            <span className="w-6 shrink-0 font-mono text-faint">{t.position}</span>
            <span className="min-w-0 flex-1 truncate text-foreground">{t.title}</span>
            <span className="shrink-0 font-mono text-faint">{t.duration}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
