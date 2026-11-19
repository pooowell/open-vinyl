"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** On phones, scales its content down to fit the screen below the nav when it would otherwise be cut
 *  off (any phone height, any text size). On wider screens it does nothing. */
export function Fit({ children, className = "" }: { children: ReactNode; className?: string }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const o = outer.current, i = inner.current;
    if (!o || !i) return;
    const phone = window.matchMedia("(max-width: 767px)");
    const fit = () => {
      i.style.transform = "";
      o.style.height = "";
      if (!phone.matches) return;
      const room = window.innerHeight - 56 - 24; // below the nav, with a little air
      const h = i.offsetHeight;
      if (h <= room) return;
      const s = Math.max(0.6, room / h);
      i.style.transform = `scale(${s})`;
      o.style.height = `${h * s}px`;
    };
    const ro = new ResizeObserver(fit);
    ro.observe(i);
    window.addEventListener("resize", fit);
    phone.addEventListener("change", fit);
    fit();
    return () => { ro.disconnect(); window.removeEventListener("resize", fit); phone.removeEventListener("change", fit); };
  }, []);
  return (
    <div ref={outer} className={`w-full ${className}`}>
      <div ref={inner} className="w-full origin-top">{children}</div>
    </div>
  );
}
