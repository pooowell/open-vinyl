"use client";

import { AnimatePresence, MotionConfig, motion, useInView, useReducedMotion, type Variants } from "motion/react";
import { useEffect, useRef, useState } from "react";
import data from "@/data/examples.json";
import { LogoMark } from "./logo";
import { RequestText } from "./request-text";

type Album = { id: string; artist: string | null; title: string; year: number | null; vinyl_versions: number; cover: string | null };
type Pressing = { id: number; country: string | null; year: number | null; label: { name: string; catno: string | null }[]; format: string[] };

const STEPS = [
  { key: "search", title: "Search", line: "Find any album by artist or title.", build: "rows of records" },
  { key: "barcode", title: "Scan a barcode", line: "One barcode in. The album out, with every pressing it could be.", build: "which pressing is it?" },
  { key: "pressing", title: "Open a pressing", line: "Everything about one copy: where, when, and the tracklist.", build: "a record page" },
] as const;
type Key = (typeof STEPS)[number]["key"];
type Step = (typeof STEPS)[number];

const EASE = [0.22, 1, 0.36, 1] as const;

// Result animation: when a step scrolls into view, the card glides in, then its contents arrive one by
// one. Transforms and opacity only (no blur filters), so it stays smooth.
const panelIn: Variants = {
  hidden: { opacity: 0, x: 32 },
  show: { opacity: 1, x: 0, transition: { duration: 0.55, ease: EASE, delayChildren: 0.15, staggerChildren: 0.07 } },
};
const listIn: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.06 } } };
const fastListIn: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.03 } } };
const itemIn: Variants = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.45, ease: EASE } },
};
// Covers drop onto the page with a quarter turn, like a record set on the platter.
const coverIn: Variants = {
  hidden: { opacity: 0, scale: 0.6, rotate: -30 },
  show: { opacity: 1, scale: 1, rotate: 0, transition: { type: "spring", stiffness: 220, damping: 18 } },
};

/**
 * Three example calls, each in a panel: the request on the left, what it returns on the right, rendered
 * the way an app would show it, with the raw json in a dropdown. The responses are real, captured from
 * the API at build time (src/data/examples.json), so nothing is requested when the page loads.
 */
export function Examples() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
        {STEPS.map((step, i) => step.key === "search" ? (
          <SearchStep key={step.key} step={step} index={i + 1} total={STEPS.length} />
        ) : (
          <motion.div
            key={step.key}
            data-snap
            className="panel mx-auto grid w-full grid-cols-[minmax(0,1fr)] items-center gap-10 p-6 sm:p-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:gap-16"
            initial="hidden"
            whileInView="show"
            viewport={{ once: true, amount: 0.35 }}
          >
            <motion.div variants={itemIn} className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
              <span className="font-mono text-sm text-faint">0{i + 1} / 0{STEPS.length}</span>
              <h3 className="headline text-4xl sm:text-5xl">{step.title}</h3>
              <p className="max-w-md text-lg text-muted">{step.line}</p>
              <RequestLine step={step} />
            </motion.div>
            <Panel step={step} />
          </motion.div>
        ))}
      </div>
    </MotionConfig>
  );
}

/** The request, as one minimal line. */
function RequestLine({ step }: { step: Step }) {
  return <RequestText text={data[step.key].request} />;
}

const QUERY = "radiohead";

/** Step 1: a search box types the query and sends it once it's on screen; then the request line and
 *  the results arrive. Shown in full at once with reduced motion. */
function SearchStep({ step, index, total }: { step: Step; index: number; total: number }) {
  const box = useRef<HTMLDivElement>(null);
  const inView = useInView(box, { once: true, amount: 0.6 });
  const reduce = useReducedMotion();
  const [typed, setTyped] = useState("");
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!inView) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (reduce) {
      timers.push(setTimeout(() => { setTyped(QUERY); setSent(true); }, 0));
    } else {
      [...QUERY].forEach((_, i) => timers.push(setTimeout(() => setTyped(QUERY.slice(0, i + 1)), 350 + i * 70)));
      timers.push(setTimeout(() => setSent(true), 350 + QUERY.length * 70 + 450));
    }
    return () => timers.forEach(clearTimeout);
  }, [inView, reduce]);

  return (
    <motion.div
      data-snap
      className="panel mx-auto grid w-full grid-cols-[minmax(0,1fr)] items-center gap-10 p-6 sm:p-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:gap-16"
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, amount: 0.35 }}
    >
      <motion.div variants={itemIn} className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
        <span className="font-mono text-sm text-faint">0{index} / 0{total}</span>
        <h3 className="headline text-4xl sm:text-5xl">{step.title}</h3>
        <p className="max-w-md text-lg text-muted">{step.line}</p>
        <div ref={box} className="card flex items-center gap-3 py-2 pl-4 pr-2" aria-hidden="true">
          <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-faint" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <span className="min-w-0 flex-1 truncate text-base text-ink">
            {typed || <span className="text-faint">Artist or title</span>}
            {!sent && <span className="caret ml-px inline-block h-5 w-px translate-y-1 bg-ink" />}
          </span>
          <span className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${sent ? "bg-white/10 text-muted" : typed === QUERY ? "bg-white text-black" : "bg-white/[0.06] text-faint"}`}>Search</span>
        </div>
        <div className="min-h-[1.5em]">
          <AnimatePresence>
            {sent && (
              <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }}>
                <RequestLine step={step} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
      <Panel step={step} ready={sent} />
    </motion.div>
  );
}

// For a panel that waits for its request: the frame stays put, the contents arrive when it is sent.
const panelReady: Variants = { hidden: {}, show: { transition: { delayChildren: 0.05, staggerChildren: 0.07 } } };

function Panel({ step, ready }: { step: Step; ready?: boolean }) {
  const [open, setOpen] = useState(false);
  const body = data[step.key].response as unknown as Record<string, unknown>;
  const waits = ready !== undefined;
  return (
    <motion.div variants={waits ? panelReady : panelIn} {...(waits ? { initial: "hidden", animate: ready ? "show" : "hidden" } : {})}
                className="card w-full overflow-hidden">
      <motion.div variants={itemIn} className="border-b border-line px-4 py-3 font-mono text-sm text-muted sm:px-6 sm:text-[0.9375rem]">
        → <span className="text-ink">{step.build}</span>
      </motion.div>
      <div className="p-4 sm:p-6">
        <Rendered kind={step.key} body={body} />
      </div>
      <motion.div variants={itemIn} className="border-t border-line">
        <button onClick={() => setOpen((o) => !o)} aria-expanded={open}
                className="flex w-full items-center gap-2 px-4 py-3 font-mono text-[0.8125rem] text-muted hover:text-ink sm:px-6 sm:text-sm">
          <motion.span animate={{ rotate: open ? 90 : 0 }} className="inline-block">▸</motion.span> json
        </button>
        <AnimatePresence initial={false}>
          {open && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.35, ease: EASE }} className="overflow-hidden">
              <pre className="max-h-[20rem] overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] px-4 pb-4 font-mono text-[0.8125rem] leading-relaxed text-muted sm:px-6 sm:text-sm">
                {JSON.stringify(body, null, 2)}
              </pre>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </motion.div>
  );
}

function Rendered({ kind, body }: { kind: Key; body: Record<string, unknown> }) {
  const empty = <motion.p variants={itemIn} className="font-mono text-sm sm:text-[0.9375rem] text-faint">nothing came back for this request.</motion.p>;
  if ("detail" in body) return <motion.p variants={itemIn} className="font-mono text-sm sm:text-[0.9375rem] text-warn">{String(body.detail)}</motion.p>;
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
    <motion.img variants={coverIn} src={src} alt={alt} className={`${size} shrink-0 rounded bg-sunken object-cover`} />
  ) : (
    <motion.div variants={coverIn} className={`${size} grid shrink-0 place-items-center rounded bg-sunken text-faint`}>
      <LogoMark className="h-1/2 w-1/2" />
    </motion.div>
  );
}

function Rows({ albums }: { albums: Album[] }) {
  return (
    <motion.ul variants={listIn} className="grid grid-cols-[minmax(0,1fr)] gap-4">
      {albums.map((a) => (
        <motion.li variants={itemIn} key={a.id} className="flex items-center gap-4">
          <Cover src={a.cover} alt={a.title} size="h-14 w-14 sm:h-16 sm:w-16" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-base sm:text-lg text-ink">{a.title}</p>
            <p className="truncate text-sm sm:text-[0.9375rem] text-muted">{[a.artist, a.year].filter(Boolean).join(" · ")}</p>
          </div>
          <span className="hidden shrink-0 font-mono sm:inline text-[0.8125rem] sm:text-sm text-faint">{a.vinyl_versions} pressings</span>
        </motion.li>
      ))}
    </motion.ul>
  );
}

function WhichPressing({ album }: { album: Album & { pressings: { matched: number; items: Pressing[] } } }) {
  return (
    <motion.div variants={listIn} className="grid gap-4">
      <motion.div variants={itemIn} className="flex items-center gap-4">
        <Cover src={album.cover} alt={album.title} size="h-20 w-20 sm:h-24 sm:w-24" />
        <div className="min-w-0">
          <p className="text-base sm:text-lg text-ink">{album.title}</p>
          <p className="text-sm sm:text-[0.9375rem] text-muted">{album.artist} · {album.year}</p>
          <p className="mt-1 font-mono text-[0.8125rem] sm:text-sm text-faint">this barcode is on {album.pressings.matched} pressings</p>
        </div>
      </motion.div>
      <motion.ul variants={listIn} className="grid divide-y divide-line rounded-md border border-line">
        {album.pressings.items.map((p) => (
          <motion.li variants={itemIn} key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-3 py-2">
            <span className="text-sm sm:text-[0.9375rem] text-ink">{[p.country, p.year ?? "undated"].filter(Boolean).join(" ")}</span>
            <span className="font-mono text-[0.8125rem] sm:text-sm text-muted">{p.label[0] ? `${p.label[0].name} ${p.label[0].catno ?? ""}` : ""}</span>
          </motion.li>
        ))}
      </motion.ul>
    </motion.div>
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
    <motion.div variants={listIn} className="grid gap-4">
      <motion.div variants={itemIn} className="flex items-center gap-4">
        <Cover src={p.album?.cover ?? null} alt={p.title} size="h-20 w-20 sm:h-24 sm:w-24" />
        <div className="min-w-0">
          <p className="text-base sm:text-lg text-ink">{p.title}</p>
          <p className="text-sm sm:text-[0.9375rem] text-muted">{p.artist}</p>
          <p className="mt-1 font-mono text-[0.8125rem] sm:text-sm text-faint">
            {[p.country, p.released].filter(Boolean).join(" · ")}
          </p>
        </div>
      </motion.div>
      <motion.ol variants={fastListIn} className="grid gap-1">
        {(p.tracklist ?? []).map((t) => (
          <motion.li variants={itemIn} key={`${t.position}-${t.title}`} className="flex gap-3 text-sm sm:text-[0.9375rem]">
            <span className="w-6 shrink-0 font-mono text-faint">{t.position}</span>
            <span className="min-w-0 flex-1 truncate text-ink">{t.title}</span>
            <span className="shrink-0 font-mono text-faint">{t.duration}</span>
          </motion.li>
        ))}
      </motion.ol>
    </motion.div>
  );
}
