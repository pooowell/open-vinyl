"use client";

import { AnimatePresence, MotionConfig, motion, type Variants } from "motion/react";
import { useCallback, useState } from "react";
import data from "@/data/examples.json";
import { LogoMark } from "./logo";

type Album = { id: string; artist: string | null; title: string; year: number | null; vinyl_versions: number; cover: string | null };
type Pressing = { id: number; country: string | null; year: number | null; label: { name: string; catno: string | null }[]; format: string[] };

const STEPS = [
  { key: "search", title: "Search", line: "Find any album by artist or title.", build: "rows of records" },
  { key: "barcode", title: "Scan a barcode", line: "One barcode in. The album out, with every pressing it could be.", build: "which pressing is it?" },
  { key: "pressing", title: "Open a pressing", line: "Everything about one copy: where, when, and the tracklist.", build: "a record page" },
] as const;
type Key = (typeof STEPS)[number]["key"];
type Step = (typeof STEPS)[number];

const API = process.env.NEXT_PUBLIC_API_URL ?? "https://api.openvinyl.dev";

type Live = { body: unknown; status: number; ms: number; retryAfter: string | null };

const EASE = [0.22, 1, 0.36, 1] as const;

// Result animation: the card glides in, then its contents arrive one by one.
const panelIn: Variants = {
  hidden: { opacity: 0, x: 40, scale: 0.97 },
  show: { opacity: 1, x: 0, scale: 1, transition: { duration: 0.55, ease: EASE, delayChildren: 0.2, staggerChildren: 0.08 } },
};
const listIn: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.07 } } };
const fastListIn: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.035 } } };
const itemIn: Variants = {
  hidden: { opacity: 0, y: 16, filter: "blur(6px)" },
  show: { opacity: 1, y: 0, filter: "blur(0px)", transition: { duration: 0.45, ease: EASE } },
};
// Covers drop onto the page with a quarter turn, like a record set on the platter.
const coverIn: Variants = {
  hidden: { opacity: 0, scale: 0.6, rotate: -30 },
  show: { opacity: 1, scale: 1, rotate: 0, transition: { type: "spring", stiffness: 220, damping: 18 } },
};

/**
 * Three steps, one screen each. Before a request a step is just its title and the request line, centered,
 * with a send button. Pressing it slides the text left and brings in the rendered live response, its
 * records arriving one by one, with the raw json in a dropdown. Nothing calls the api until you press.
 */
export function Examples() {
  const [live, setLive] = useState<Partial<Record<Key, Live>>>({});
  const [loading, setLoading] = useState<Key | null>(null);
  const [error, setError] = useState<Partial<Record<Key, string>>>({});

  const request = useCallback(async (key: Key) => {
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

  return (
    <MotionConfig reducedMotion="user">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
        {STEPS.map((step, i) => {
          const result = live[step.key];
          const shown = !!result && result.status !== 429;
          return (
            <motion.div
              key={step.key}
              data-snap
              className={`panel mx-auto grid min-h-[24rem] w-full grid-cols-[minmax(0,1fr)] content-center items-center gap-10 p-6 sm:p-10 ${
                shown ? "md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:gap-16" : "justify-items-center"}`}
              initial={{ opacity: 0, y: 48, scale: 0.98 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              viewport={{ amount: 0.55 }}
              transition={{ duration: 0.6, ease: EASE }}
            >
              <motion.div layout transition={{ duration: 0.6, ease: EASE }} className="grid w-full min-w-0 max-w-xl grid-cols-[minmax(0,1fr)] gap-4">
                <motion.span layout="position" className="font-mono text-sm text-faint">0{i + 1} / 0{STEPS.length}</motion.span>
                <motion.h3 layout="position" className="headline text-4xl sm:text-5xl">{step.title}</motion.h3>
                <motion.p layout="position" className="max-w-md text-lg text-muted">{step.line}</motion.p>
                <motion.div layout="position">
                  <RequestLine step={step} live={result} loading={loading === step.key}
                               error={error[step.key]} onRequest={() => request(step.key)} />
                </motion.div>
              </motion.div>
              <AnimatePresence>
                {shown && <Panel key={`${step.key}-${result!.ms}`} step={step} live={result!} />}
              </AnimatePresence>
            </motion.div>
          );
        })}
      </div>
    </MotionConfig>
  );
}

function RequestLine({ step, live, loading, error, onRequest }: {
  step: Step; live?: Live; loading: boolean; error?: string; onRequest: () => void;
}) {
  const [method, ...rest] = data[step.key].request.split(" ");
  const fresh = !live && !loading;
  return (
    <div className="card grid overflow-hidden">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3 sm:px-5">
        <code className="one-line min-w-0 flex-1 basis-60 font-mono text-sm text-ink sm:text-base">
          <span className="text-good">{method}</span> {rest.join(" ")}
        </code>
        <motion.button
          onClick={onRequest}
          disabled={loading}
          whileHover={{ scale: 1.04 }}
          whileTap={{ scale: 0.96 }}
          animate={fresh ? { boxShadow: ["0 0 0 0 rgba(255,255,255,0.35)", "0 0 0 10px rgba(255,255,255,0)"] } : { boxShadow: "0 0 0 0 rgba(255,255,255,0)" }}
          transition={fresh ? { boxShadow: { duration: 1.8, repeat: Infinity, ease: "easeOut" } } : {}}
          className={`flex shrink-0 items-center gap-2 rounded-full px-4 py-2 font-mono text-sm transition-colors ${
            live ? "border border-line text-ink hover:border-faint" : "bg-ink text-bg"}`}
        >
          {loading
            ? <><motion.span className="inline-flex" animate={{ rotate: 360 }} transition={{ duration: 0.8, repeat: Infinity, ease: "linear" }}><LogoMark className="h-4 w-4" /></motion.span>calling…</>
            : live ? "send again" : <>send request <span aria-hidden="true">→</span></>}
        </motion.button>
      </div>
      <AnimatePresence initial={false}>
        {(error || live) && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                      className="overflow-hidden">
            <div className="border-t border-line px-4 py-2 font-mono text-xs text-faint sm:px-5">
              {error ? <span className="text-warn">{error}</span>
                : live!.status === 429 ? <span className="text-warn">rate limit reached. try again in {live!.retryAfter ?? "a few"}s.</span>
                : <span><span className={live!.status < 300 ? "text-good" : "text-warn"}>{live!.status}</span> · {live!.ms} ms</span>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Panel({ step, live }: { step: Step; live: Live }) {
  const [open, setOpen] = useState(false);
  const body = live.body as Record<string, unknown>;
  return (
    <motion.div variants={panelIn} initial="hidden" animate="show" exit={{ opacity: 0, x: 40, transition: { duration: 0.25 } }}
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
    <motion.ul variants={listIn} className="grid gap-4">
      {albums.map((a) => (
        <motion.li variants={itemIn} key={a.id} className="flex items-center gap-4">
          <Cover src={a.cover} alt={a.title} size="h-14 w-14 sm:h-16 sm:w-16" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-base sm:text-lg text-ink">{a.title}</p>
            <p className="truncate text-sm sm:text-[0.9375rem] text-muted">{[a.artist, a.year].filter(Boolean).join(" · ")}</p>
          </div>
          <span className="shrink-0 font-mono text-[0.8125rem] sm:text-sm text-faint">{a.vinyl_versions} pressings</span>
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
