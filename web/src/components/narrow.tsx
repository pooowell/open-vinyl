"use client";

/* The narrowing: one album's 674 pressings as 674 marks. Real filters land one by one as the section
   scrolls (all counts captured from the API in src/data/v2.json) until one copy is left, picked out
   by the code etched in its run-out groove. The frame holds while the state advances. */

import { motion, useInView, useMotionValueEvent, useScroll, useSpring, useTransform } from "motion/react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import v2 from "@/data/v2.json";
import { Fit } from "./fit";
import { RequestText } from "./request-text";

const ALBUM = v2.album as { title: string; artist: string; cover: string | null; vinyl_versions: number };
const STAGES = [
  ...v2.funnel.map((f) => ({ label: f.label, total: f.total, request: f.request })),
  { label: "Run-out etching SMAS-1-11163 F2", total: 1, request: v2.runout.request },
];
const RELEASE = (v2.runout.top as { id: number }).id;

export function Narrow({ index, total, title, line }: { index: number; total: number; title: string; line: string }) {
  const ref = useRef<HTMLElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState(0);
  const [phone, setPhone] = useState(false);
  const [run, setRun] = useState(0); // bumps to replay on phones
  const inView = useInView(panel, { amount: 0.6 });
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const set = () => setPhone(mq.matches);
    const t = setTimeout(set, 0);
    mq.addEventListener("change", set);
    return () => { clearTimeout(t); mq.removeEventListener("change", set); };
  }, []);

  // Phones: a flick is momentum, not steady scrolling, so scroll-driven steps fly past. There the
  // narrowing plays itself once the panel is on screen, one filter at a time, with a replay.
  useEffect(() => {
    if (!phone || !inView) return;
    let k = 0;
    const id = setInterval(() => {
      k += 1;
      setStage(Math.min(k, STAGES.length - 1));
      if (k >= STAGES.length - 1) clearInterval(id);
    }, 1200);
    return () => clearInterval(id);
  }, [phone, inView, run]);
  // Desktop: six steps across the first 85% of the section; the rest holds on the single copy.
  useMotionValueEvent(scrollYProgress, "change", (p) => {
    if (phone) return;
    setStage(Math.max(0, Math.min(STAGES.length - 1, Math.floor((p / 0.85) * STAGES.length))));
  });
  const s = STAGES[stage];
  const last = stage === STAGES.length - 1;
  // The count runs from one total to the next instead of jumping, so each filter reads as a change.
  const count = useSpring(STAGES[0].total, { stiffness: 90, damping: 22 });
  const shown = useTransform(count, (v) => Math.round(v).toLocaleString("en-US"));
  useEffect(() => { count.set(s.total); }, [count, s.total]);

  return (
    <section id="narrow" ref={ref} data-no-snap data-diag="step 2" className="relative md:h-[360vh]">
      <div className="flex min-h-[calc(100svh-3.5rem)] items-center md:sticky md:top-14 md:h-[calc(100svh-3.5rem)]">
        <Fit>
        <div ref={panel} className="panel mx-auto grid w-full grid-cols-[minmax(0,1fr)] gap-6 p-5 sm:p-8 md:grid-cols-[minmax(16rem,0.85fr)_minmax(0,1.15fr)] md:gap-12">
          <div className="grid content-start gap-5">
            <div className="grid gap-4">
              <span className="font-mono text-sm text-faint">0{index} / 0{total}</span>
              <h3 className="headline text-3xl sm:text-4xl">{title}</h3>
              <p className="max-w-md text-sm text-muted sm:text-base">{line}</p>
            </div>
            <div className="hidden items-center gap-4 md:flex">
              {/* Cover Art Archive images are linked, never stored. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {ALBUM.cover && <img src={ALBUM.cover} alt="" className="h-14 w-14 rounded-md object-cover" />}
              <div className="min-w-0">
                <p className="truncate font-medium text-ink">{ALBUM.title}</p>
                <p className="truncate text-sm text-muted">{ALBUM.artist}</p>
              </div>
            </div>
            <div className="grid gap-2 md:hidden">
              <div className="flex gap-1" aria-hidden="true">
                {STAGES.slice(1).map((_, i) => (
                  <span key={i} className={`h-1 flex-1 rounded-full transition-colors duration-300 ${i < stage ? "bg-white" : "bg-white/15"}`} />
                ))}
              </div>
              <p className="flex justify-between gap-4 text-[0.8125rem]">
                <span className="text-ink">{stage === 0 ? "No filters yet" : `Filter ${stage} of ${STAGES.length - 1}: ${s.label}`}</span>
                {last && (
                  <button type="button" onClick={() => { setStage(0); setRun((r) => r + 1); }}
                          className="shrink-0 text-muted underline underline-offset-2">Replay</button>
                )}
              </p>
            </div>
            <ol className="hidden text-[0.8125rem] md:grid">
              {STAGES.map((f, i) => (
                <li key={f.label}
                    className={`flex justify-between gap-4 border-b border-white/[0.06] py-1.5 transition-colors duration-300 ${
                      i === stage ? "text-ink" : i < stage ? "text-muted" : "text-faint/60"}`}>
                  <span className="flex items-center gap-2">
                    <span className={`h-1.5 w-1.5 rounded-full ${i <= stage ? "bg-white" : "bg-white/15"}`} />
                    {f.label}
                  </span>
                  <span className="tabular-nums">{f.total.toLocaleString("en-US")}</span>
                </li>
              ))}
            </ol>
            <RequestText text={s.request} className="min-h-[3.25em]" />
          </div>

          <div className="grid content-center gap-5">
            <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <motion.span className="headline text-5xl tabular-nums sm:text-6xl">{shown}</motion.span>
              <span className="text-muted">{last ? `one pressing: release ${RELEASE}` : "pressings match"}</span>
            </p>
            <Marks lit={s.total} />
          </div>
        </div>
        </Fit>
      </div>
    </section>
  );
}

/** 674 marks with a fixed shuffled rank; a mark is lit while its rank is under the count, so every
 *  filter's survivors are a subset of the last one's. Opacity only, in CSS. */
const Marks = memo(function Marks({ lit }: { lit: number }) {
  const ranks = useMemo(() => {
    const r = Array.from({ length: ALBUM.vinyl_versions }, (_, i) => i);
    let seed = 7;
    for (let i = r.length - 1; i > 0; i--) {
      seed = (seed * 16807) % 2147483647;
      const j = seed % (i + 1);
      [r[i], r[j]] = [r[j], r[i]];
    }
    return r;
  }, []);
  return (
    <div className="narrow-marks" style={{ "--lit": lit } as React.CSSProperties} data-final={lit === 1 || undefined} aria-hidden="true">
      {ranks.map((rank, i) => <i key={i} style={{ "--r": rank } as React.CSSProperties} data-one={rank === 0 || undefined} />)}
    </div>
  );
});
