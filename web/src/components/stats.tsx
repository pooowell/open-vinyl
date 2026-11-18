"use client";

import { animate, motion, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

const EASE = [0.22, 1, 0.36, 1] as const;

// From the current catalog build (same numbers as docs.openvinyl.dev/catalog).
const TOTALS = [
  { value: 8.1, suffix: "M", decimals: 1, label: "vinyl pressings" },
  { value: 3.9, suffix: "M", decimals: 1, label: "albums" },
  { value: 55, suffix: "M", decimals: 0, label: "tracks" },
  { value: 273, suffix: "", decimals: 0, label: "countries" },
];
const DECADES = [
  { label: "50s", name: "1950s", value: 301412 },
  { label: "60s", name: "1960s", value: 1008960 },
  { label: "70s", name: "1970s", value: 1487906 },
  { label: "80s", name: "1980s", value: 1408698 },
  { label: "90s", name: "1990s", value: 658838 },
  { label: "00s", name: "2000s", value: 534683 },
  { label: "10s", name: "2010s", value: 667779 },
  { label: "20s", name: "2020s", value: 635359 },
];
const MAX = Math.max(...DECADES.map((d) => d.value));

/** The catalog in numbers: totals that count up, and pressings by decade with bars that grow in. */
export function Stats() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.4 });
  const [hover, setHover] = useState<number | null>(null);

  return (
    <div ref={ref} className="panel grid overflow-hidden">
      <div className="grid grid-cols-2 md:grid-cols-4">
        {TOTALS.map((t, i) => (
          <motion.div key={t.label}
                      className="grid gap-2 border-white/[0.08] p-6 sm:p-8 [&:nth-child(n+3)]:border-t md:[&:nth-child(n+3)]:border-t-0 [&:not(:first-child)]:border-l max-md:[&:nth-child(3)]:border-l-0"
                      initial={{ opacity: 0, y: 24 }} animate={seen ? { opacity: 1, y: 0 } : {}}
                      transition={{ duration: 0.6, ease: EASE, delay: i * 0.08 }}>
            <span className="headline text-4xl sm:text-6xl">
              <CountUp to={t.value} decimals={t.decimals} start={seen} />{t.suffix}
            </span>
            <span className="text-sm text-muted">{t.label}</span>
          </motion.div>
        ))}
      </div>

      <div className="grid gap-4 border-t border-white/[0.08] p-6 sm:p-8">
        <div className="flex items-baseline justify-between gap-4 text-sm">
          <span className="text-muted">Pressings by decade</span>
          <span className="font-mono text-ink tabular-nums">
            {hover === null ? "" : `${DECADES[hover].name} · ${DECADES[hover].value.toLocaleString("en-US")}`}
          </span>
        </div>
        <div className="flex h-44 items-end gap-2 sm:h-60 sm:gap-4" onMouseLeave={() => setHover(null)}>
          {DECADES.map((d, i) => (
            <div key={d.label} className="flex h-full flex-1 flex-col justify-end gap-2" onMouseEnter={() => setHover(i)}>
              <div className="relative flex-1">
              <motion.div
                className="absolute inset-x-0 bottom-0 origin-bottom rounded-t-md bg-gradient-to-t from-white/20 to-white"
                style={{ height: `${(d.value / MAX) * 100}%` }}
                initial={{ scaleY: 0, opacity: 0.2 }}
                animate={seen ? { scaleY: 1, opacity: hover === null ? 0.6 : hover === i ? 0.95 : 0.25 } : {}}
                transition={{ scaleY: { duration: 0.9, ease: EASE, delay: 0.3 + i * 0.07 }, opacity: { duration: 0.2 } }}
              />
              </div>
              <span className="text-center font-mono text-xs text-faint">{d.label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function CountUp({ to, decimals, start }: { to: number; decimals: number; start: boolean }) {
  const reduce = useReducedMotion();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!start || reduce) return;
    const controls = animate(0, to, { duration: 1.4, ease: EASE, onUpdate: setN });
    return () => controls.stop();
  }, [start, to, reduce]);
  return <span className="tabular-nums">{(reduce && start ? to : n).toFixed(decimals)}</span>;
}
