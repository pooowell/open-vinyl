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
    <div ref={ref} className="mx-auto grid w-full max-w-5xl gap-14">
      <div className="grid grid-cols-2 gap-y-10 md:grid-cols-4">
        {TOTALS.map((t, i) => (
          <motion.div key={t.label} className="grid justify-items-center gap-2 text-center"
                      initial={{ opacity: 0, y: 24 }} animate={seen ? { opacity: 1, y: 0 } : {}}
                      transition={{ duration: 0.6, ease: EASE, delay: i * 0.08 }}>
            <span className="font-pixel text-5xl text-ink sm:text-6xl">
              <CountUp to={t.value} decimals={t.decimals} start={seen} />{t.suffix}
            </span>
            <span className="font-mono text-sm text-muted">{t.label}</span>
          </motion.div>
        ))}
      </div>

      <div className="grid gap-4">
        <div className="flex items-baseline justify-between gap-4 font-mono text-sm">
          <span className="text-muted">pressings by decade</span>
          <span className="text-ink tabular-nums">
            {hover === null ? "" : `${DECADES[hover].name} · ${DECADES[hover].value.toLocaleString("en-US")}`}
          </span>
        </div>
        <div className="flex h-48 items-end gap-2 sm:h-64 sm:gap-4" onMouseLeave={() => setHover(null)}>
          {DECADES.map((d, i) => (
            <div key={d.label} className="flex h-full flex-1 flex-col justify-end gap-2" onMouseEnter={() => setHover(i)}>
              <motion.div
                className="w-full origin-bottom rounded-t-sm bg-ink"
                style={{ height: `${(d.value / MAX) * 100}%` }}
                initial={{ scaleY: 0, opacity: 0.2 }}
                animate={seen ? { scaleY: 1, opacity: hover === null ? 0.55 : hover === i ? 0.9 : 0.25 } : {}}
                transition={{ scaleY: { duration: 0.9, ease: EASE, delay: 0.3 + i * 0.07 }, opacity: { duration: 0.2 } }}
              />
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
