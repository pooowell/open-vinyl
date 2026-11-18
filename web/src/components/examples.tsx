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

/** Real API responses (captured from the API) next to what an app can render from them. */
export function Examples() {
  const [active, setActive] = useState<(typeof EXAMPLES)[number]["key"]>("search");
  const ex = data[active];
  const meta = EXAMPLES.find((e) => e.key === active)!;

  return (
    <div className="grid gap-4">
      <div role="tablist" aria-label="Example" className="flex gap-1">
        {EXAMPLES.map((e) => (
          <button
            key={e.key}
            role="tab"
            aria-selected={e.key === active}
            onClick={() => setActive(e.key)}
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
          <div className="border-b border-line px-4 py-3 font-mono text-[13px] text-ink">{ex.request}</div>
          <pre className="max-h-[420px] min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] p-4 font-mono text-[12px] leading-relaxed text-muted">
            {JSON.stringify(ex.response, null, 2)}
          </pre>
        </div>
        <div className="card min-w-0">
          <div className="border-b border-line px-4 py-3 font-mono text-[13px] text-muted">
            → <span className="text-ink">{meta.build}</span>
          </div>
          <div className="p-4">
            {active === "search" && <Rows albums={data.search.response.albums as Album[]} />}
            {active === "barcode" && <WhichPressing album={data.barcode.response.albums[0] as Album & { pressings: { matched: number; items: Pressing[] } }} />}
            {active === "pressing" && <RecordPage p={data.pressing.response} />}
          </div>
        </div>
      </div>
    </div>
  );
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

function RecordPage({ p }: { p: typeof data.pressing.response }) {
  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-4">
        <Cover src={p.album.cover} alt={p.title} size="h-20 w-20" />
        <div className="min-w-0">
          <p className="text-[15px] text-ink">{p.title}</p>
          <p className="text-[13px] text-muted">{p.artist}</p>
          <p className="mt-1 font-mono text-[12px] text-faint">
            {p.country} · {p.released} · {p.label[0]?.name} {p.label[0]?.catno}
          </p>
        </div>
      </div>
      <ol className="grid gap-1">
        {p.tracklist.map((t) => (
          <li key={`${t.position}-${t.title}`} className="flex gap-3 text-[13px]">
            <span className="w-6 shrink-0 font-mono text-faint">{t.position}</span>
            <span className="min-w-0 flex-1 truncate text-ink">{t.title}</span>
            <span className="shrink-0 font-mono text-faint">{t.duration}</span>
          </li>
        ))}
      </ol>
      {p.identifiers.runouts[0] && (
        <p className="font-mono text-[12px] text-faint">runout: {p.identifiers.runouts[0].value}</p>
      )}
    </div>
  );
}
