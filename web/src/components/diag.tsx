"use client";

import { useEffect, useState } from "react";

/** Device diagnostic: open the page with ?diag=1 on the phone. Shows the real viewport sizes and where
 *  each step sits, so one screenshot says why something is cut off. Not rendered otherwise. */
export function Diag() {
  const [on, setOn] = useState(false);
  const [lines, setLines] = useState<string[]>([]);
  useEffect(() => {
    if (!new URLSearchParams(location.search).has("diag")) return;
    const probe = (unit: string) => {
      const d = document.createElement("div");
      d.style.cssText = `position:absolute;visibility:hidden;height:100${unit}`;
      document.body.appendChild(d);
      const h = d.offsetHeight; d.remove(); return h;
    };
    const tick = () => {
      const out = [
        `inner ${innerWidth}x${innerHeight}  visual ${Math.round(visualViewport?.height ?? 0)}  dpr ${devicePixelRatio}`,
        `svh ${probe("svh")}  dvh ${probe("dvh")}  lvh ${probe("lvh")}  font ${getComputedStyle(document.documentElement).fontSize}`,
        `scrollY ${Math.round(scrollY)}`,
      ];
      document.querySelectorAll<HTMLElement>("[data-diag]").forEach((el) => {
        const b = el.getBoundingClientRect();
        if (b.bottom > 0 && b.top < innerHeight) out.push(`${el.dataset.diag}: top ${Math.round(b.top)} bottom ${Math.round(b.bottom)} h ${Math.round(b.height)}`);
      });
      setLines(out);
    };
    const id = setInterval(() => { setOn(true); tick(); }, 250);
    return () => clearInterval(id);
  }, []);
  if (!on) return null;
  return (
    <pre className="pointer-events-none fixed inset-x-2 bottom-2 z-[100] rounded-md bg-black/85 p-2 font-mono text-[10px] leading-snug text-green-300">
      {lines.join("\n")}
    </pre>
  );
}
