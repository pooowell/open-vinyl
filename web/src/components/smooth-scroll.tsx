"use client";

import Lenis from "lenis";
import { useEffect } from "react";

const SNAP_RANGE = 0.35; // snap when a section's centre is within 35% of the screen height of the middle
const IDLE_MS = 140;     // how long scrolling must be still before snapping

/**
 * Smooth wheel scrolling (Lenis), plus a soft snap: once scrolling settles, a [data-snap] section near
 * the middle of the screen glides to centre. Sections taller than the screen are left alone, so you can
 * read through them without being pulled back. Off with reduced motion.
 */
export function SmoothScroll() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const lenis = new Lenis({ lerp: 0.09, smoothWheel: true });
    let frame = requestAnimationFrame(function raf(t) {
      lenis.raf(t);
      frame = requestAnimationFrame(raf);
    });

    let touching = false;
    let snapping = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const snap = () => {
      if (touching || snapping) return;
      const vh = window.innerHeight;
      let best: { el: HTMLElement; offset: number } | null = null;
      for (const el of document.querySelectorAll<HTMLElement>("[data-snap]")) {
        const box = el.getBoundingClientRect();
        if (box.height > vh * 1.02) continue; // too tall to centre: let the reader scroll through it
        const offset = box.top + box.height / 2 - vh / 2;
        if (Math.abs(offset) < vh * SNAP_RANGE && (!best || Math.abs(offset) < Math.abs(best.offset))) best = { el, offset };
      }
      if (!best || Math.abs(best.offset) < 2) return;
      snapping = true;
      lenis.scrollTo(window.scrollY + best.offset, {
        duration: 0.9,
        easing: (x) => 1 - Math.pow(1 - x, 4), // ease-out: fast start, soft landing
        onComplete: () => { snapping = false; },
      });
    };
    const settle = () => {
      clearTimeout(timer);
      if (!snapping) timer = setTimeout(snap, IDLE_MS);
    };
    const touchStart = () => { touching = true; clearTimeout(timer); };
    const touchEnd = () => { touching = false; settle(); };

    window.addEventListener("scroll", settle, { passive: true });
    window.addEventListener("touchstart", touchStart, { passive: true });
    window.addEventListener("touchend", touchEnd, { passive: true });
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", settle);
      window.removeEventListener("touchstart", touchStart);
      window.removeEventListener("touchend", touchEnd);
      lenis.destroy();
    };
  }, []);
  return null;
}
