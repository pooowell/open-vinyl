"use client";

import { useState } from "react";

// From the current catalog build (same numbers as docs.openvinyl.dev/catalog).
const TOTALS = [
  { value: "8.1M", label: "vinyl pressings" },
  { value: "3.9M", label: "albums" },
  { value: "55M", label: "tracks" },
  { value: "273", label: "countries" },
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

/** Static, zero-animation catalog metrics and decade distribution. */
export function Stats() {
  const [selected, setSelected] = useState<number>(2); // 1970s peak

  return (
    <div className="panel overflow-hidden">
      <div className="grid grid-cols-2 divide-x divide-y divide-line md:grid-cols-4 md:divide-y-0">
        {TOTALS.map((t) => (
          <div key={t.label} className="grid gap-1.5 p-6 sm:p-7">
            <span className="headline text-3xl tabular-nums sm:text-5xl">{t.value}</span>
            <span className="text-xs text-secondary sm:text-sm">{t.label}</span>
          </div>
        ))}
      </div>

      <div className="grid gap-4 border-t border-line p-6 sm:p-7">
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs sm:text-sm">
          <span className="text-secondary">Pressings by decade</span>
          <span className="font-mono tabular-nums text-foreground">
            {DECADES[selected].name} · {DECADES[selected].value.toLocaleString("en-US")}
          </span>
        </div>
        <div className="flex h-36 items-end gap-2 sm:h-48 sm:gap-3">
          {DECADES.map((d, i) => {
            const active = i === selected;
            return (
              <button
                key={d.label}
                type="button"
                onClick={() => setSelected(i)}
                onMouseEnter={() => setSelected(i)}
                className="flex h-full flex-1 flex-col items-center justify-end gap-2"
                aria-label={`${d.name}: ${d.value.toLocaleString("en-US")} pressings`}
              >
                <span className="relative w-full flex-1">
                  <span
                    className={`absolute inset-x-0 bottom-0 rounded-t-sm transition-colors ${
                      active ? "bg-foreground" : "bg-foreground/30 hover:bg-foreground/55"
                    }`}
                    style={{ height: `${(d.value / MAX) * 100}%` }}
                  />
                </span>
                <span className={`font-mono text-xs ${active ? "text-foreground" : "text-faint"}`}>
                  {d.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
