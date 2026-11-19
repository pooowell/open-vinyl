"use client";

import { AnimatePresence, MotionConfig, motion, useInView, useReducedMotion, type Variants } from "motion/react";
import { useEffect, useRef, useState } from "react";
import data from "@/data/examples.json";
import { LogoMark } from "./logo";
import { Fit } from "./fit";
import { Narrow } from "./narrow";
import { RequestText } from "./request-text";

type Album = { id: string; artist: string | null; title: string; year: number | null; vinyl_versions: number; cover: string | null };

const STEPS = [
  { key: "search", title: "Search", line: "Find the album by artist or title.", build: "rows of records" },
  { key: "identify", title: "Identify your copy", line: "Scan the barcode if the sleeve has one. A 1973 pressing doesn't, so narrow it down.", build: "" },
  { key: "pressing", title: "Open the pressing", line: "Everything about that one copy: where it was pressed, who cut it, and the tracklist.", build: "a record page" },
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
      <div className="grid grid-cols-[minmax(0,1fr)]">
        {STEPS.map((step, i) => step.key === "identify" ? (
          <Narrow key={step.key} index={i + 1} total={STEPS.length} title={step.title} line={step.line} />
        ) : step.key === "search" ? (
          <Scene key={step.key} diag="step 1"><SearchStep step={step} index={i + 1} total={STEPS.length} /></Scene>
        ) : (
          <Scene key={step.key} diag="step 3"><motion.div
            className="panel mx-auto grid w-full grid-cols-[minmax(0,1fr)] items-center gap-5 p-4 sm:gap-10 sm:p-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:gap-16"
            initial="hidden"
            whileInView="show"
            viewport={{ once: true, amount: 0.35 }}
          >
            <motion.div variants={itemIn} className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:gap-4">
              <span className="font-mono text-sm text-faint">0{i + 1} / 0{STEPS.length}</span>
              <h3 className="headline text-3xl sm:text-5xl">{step.title}</h3>
              <p className="max-w-md text-sm text-muted sm:text-lg">{step.line}</p>
              <RequestLine step={step} />
            </motion.div>
            <Panel step={step} />
          </motion.div></Scene>
        ))}
      </div>
    </MotionConfig>
  );
}

/** One step as a scene: it pins in the middle of the screen while you scroll, then hands over to the
 *  next, so only one step is on screen at a time. On phones each step fills one screen instead (no pinning,
 *  which iOS Safari handles badly) and scales down if it would be cut off. */
function Scene({ children, diag }: { children: React.ReactNode; diag?: string }) {
  return (
    <section className="relative md:h-[170vh]" data-diag={diag}>
      <div className="flex min-h-[calc(100svh-3.5rem)] w-full items-center md:sticky md:top-14 md:h-[calc(100svh-3.5rem)]">
        <Fit>{children}</Fit>
      </div>
    </section>
  );
}

/** The request, as one plain line (the same style as the Identify step). */
function RequestLine({ step }: { step: Step }) {
  return <RequestText text={data[step.key as "search" | "pressing"].request} />;
}

const QUERY = "dark side of the moon";

/** Step 1: a search box types the query and sends it; then the request line and the results arrive. */
function SearchStep({ step, index, total }: { step: Step; index: number; total: number }) {
  const box = useRef<HTMLDivElement>(null);
  const inView = useInView(box, { once: true, amount: 0.6 }); // the search box itself, so phones trigger it too
  const reduce = useReducedMotion();
  const [typed, setTyped] = useState("");
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!inView) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (reduce) {
      timers.push(setTimeout(() => { setTyped(QUERY); setSent(true); }, 0));
    } else {
      [...QUERY].forEach((_, i) => timers.push(setTimeout(() => setTyped(QUERY.slice(0, i + 1)), 350 + i * 55)));
      timers.push(setTimeout(() => setSent(true), 350 + QUERY.length * 55 + 450));
    }
    return () => timers.forEach(clearTimeout);
  }, [inView, reduce]);

  return (
    <motion.div
      className="panel mx-auto grid w-full grid-cols-[minmax(0,1fr)] items-center gap-5 p-4 sm:gap-10 sm:p-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:gap-16"
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, amount: 0.35 }}
    >
      <motion.div variants={itemIn} className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:gap-4">
        <span className="font-mono text-sm text-faint">0{index} / 0{total}</span>
        <h3 className="headline text-3xl sm:text-5xl">{step.title}</h3>
        <p className="max-w-md text-sm text-muted sm:text-lg">{step.line}</p>
        <div ref={box} className="card flex items-center gap-3 py-2 pl-4 pr-2" aria-hidden="true">
          <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-faint" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <span className="min-w-0 flex-1 truncate text-base text-ink">
            {typed || <span className="text-faint">Artist or title</span>}
            {!sent && <span className="caret ml-px inline-block h-5 w-px translate-y-1 bg-ink" />}
          </span>
          <span className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${sent ? "bg-white/10 text-muted" : typed === QUERY ? "bg-white text-black" : "bg-white/[0.06] text-faint"}`}>Search</span>
        </div>
        <AnimatePresence>
          {sent && (
            <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }}>
              <RequestLine step={step} />
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
      <Panel step={step} ready={sent} />
    </motion.div>
  );
}

// For a panel that waits for its request: the frame stays put, the contents arrive when it is sent.
const panelReady: Variants = { hidden: {}, show: { transition: { delayChildren: 0.05, staggerChildren: 0.07 } } };

function Panel({ step, ready }: { step: Step; ready?: boolean }) {
  const [open, setOpen] = useState(false);
  const body = data[step.key as "search" | "pressing"].response as unknown as Record<string, unknown>;
  const waits = ready !== undefined;
  return (
    <motion.div variants={waits ? panelReady : panelIn} {...(waits ? { initial: "hidden", animate: ready ? "show" : "hidden" } : {})}
                className="card w-full overflow-hidden">
      <motion.div variants={itemIn} className="border-b border-line px-4 py-3 font-mono text-sm text-muted sm:px-6 sm:text-[0.9375rem]">
        → <span className="text-ink">{step.build}</span>
      </motion.div>
      <div className="p-3 sm:p-6">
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
    <motion.ul variants={listIn} className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:gap-4">
      {albums.map((a) => (
        <motion.li variants={itemIn} key={a.id} className="flex items-center gap-3 max-sm:[&:nth-child(n+5)]:hidden sm:gap-4">
          <Cover src={a.cover} alt={a.title} size="h-10 w-10 sm:h-16 sm:w-16" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm sm:text-lg text-ink">{a.title}</p>
            <p className="truncate text-xs sm:text-[0.9375rem] text-muted">{[a.artist, a.year].filter(Boolean).join(" · ")}</p>
          </div>
          <span className="hidden shrink-0 font-mono sm:inline text-[0.8125rem] sm:text-sm text-faint">{a.vinyl_versions} pressings</span>
        </motion.li>
      ))}
    </motion.ul>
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
    <motion.div variants={listIn} className="grid gap-3 sm:gap-4">
      <motion.div variants={itemIn} className="flex items-center gap-4">
        <Cover src={p.album?.cover ?? null} alt={p.title} size="h-14 w-14 sm:h-24 sm:w-24" />
        <div className="min-w-0">
          <p className="text-base sm:text-lg text-ink">{p.title}</p>
          <p className="text-sm sm:text-[0.9375rem] text-muted">{p.artist}</p>
          <p className="mt-1 font-mono text-[0.8125rem] sm:text-sm text-faint">
            {[p.country, p.released].filter(Boolean).join(" · ")}
          </p>
        </div>
      </motion.div>
      <Tracklist tracks={p.tracklist ?? []} />
    </motion.div>
  );
}

// Tracks slide in one by one, like a needle working down the side, once the card is properly on screen.
const tracksIn: Variants = { hidden: {}, show: { transition: { delayChildren: 0.25, staggerChildren: 0.08 } } };
const trackIn: Variants = {
  hidden: { opacity: 0, x: -18 },
  show: { opacity: 1, x: 0, transition: { duration: 0.45, ease: EASE } },
};

function Tracklist({ tracks }: { tracks: { position: string; title: string; duration: string | null }[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.6 });
  return (
    <div ref={ref} className="grid gap-3">
      <motion.ol variants={tracksIn} initial="hidden" animate={seen ? "show" : "hidden"} className="grid gap-1">
        {tracks.map((t) => (
          <motion.li variants={trackIn} key={`${t.position}-${t.title}`} className="flex gap-3 text-sm max-sm:[&:nth-child(n+5)]:hidden sm:text-[0.9375rem]">
            <span className="w-6 shrink-0 font-mono text-faint">{t.position}</span>
            <span className="min-w-0 flex-1 truncate text-ink">{t.title}</span>
            <span className="shrink-0 font-mono text-faint">{t.duration}</span>
          </motion.li>
        ))}
      </motion.ol>
      {tracks.length > 4 && (
        <motion.p initial={{ opacity: 0 }} animate={seen ? { opacity: 1 } : { opacity: 0 }} transition={{ delay: 0.25 + 4 * 0.08 + 0.2 }}
                  className="font-mono text-xs text-faint sm:hidden">+ {tracks.length - 4} more tracks</motion.p>
      )}
    </div>
  );
}
