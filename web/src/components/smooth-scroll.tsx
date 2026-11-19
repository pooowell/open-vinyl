"use client";

import Lenis from "lenis";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

const SNAP_RANGE = 0.35; // snap when a section's centre is within 35% of the screen height of the middle
const IDLE_MS = 140;     // how long scrolling must be still before snapping
const USER_MS = 800;     // only snap after scrolling the reader did (wheel, touch, keys) within this long

/**
 * Smooth wheel scrolling (Lenis), plus a soft snap: once scrolling settles, a [data-snap] section near
 * the middle of the screen glides to centre. Sections taller than the screen are left alone, so you can
 * read through them without being pulled back. Off with reduced motion.
 */
export function SmoothScroll() {
  const path = usePathname();
  useEffect(() => {
    // /v2 runs its own scroll engine; two smoothers on one page fight each other.
    if (path?.startsWith("/v2")) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const lenis = new Lenis({ lerp: 0.09, smoothWheel: true });
    let frame = requestAnimationFrame(function raf(t) {
      lenis.raf(t);
      frame = requestAnimationFrame(raf);
    });

    let touching = false;
    let lastInput = 0; // when the reader last scrolled; layout shifts and clicks never trigger a snap
    const input = () => { lastInput = performance.now(); };
    const keyInput = (e: KeyboardEvent) => {
      if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", " ", "Home", "End"].includes(e.key)) input();
    };
    let snapping = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const snap = () => {
      if (touching || snapping || performance.now() - lastInput > USER_MS + IDLE_MS) return;
      const vh = window.innerHeight;
      // Inside a pinned section that drives its own state (data-no-snap), never snap.
      for (const el of document.querySelectorAll<HTMLElement>("[data-no-snap]")) {
        const b = el.getBoundingClientRect();
        if (b.top < vh * 0.5 && b.bottom > vh * 0.5) return;
      }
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
    const touchStart = () => { touching = true; input(); clearTimeout(timer); };
    const touchEnd = () => { touching = false; input(); settle(); };

    window.addEventListener("scroll", settle, { passive: true });
    window.addEventListener("wheel", input, { passive: true });
    window.addEventListener("keydown", keyInput);
    window.addEventListener("touchstart", touchStart, { passive: true });
    window.addEventListener("touchend", touchEnd, { passive: true });
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", settle);
      window.removeEventListener("wheel", input);
      window.removeEventListener("keydown", keyInput);
      window.removeEventListener("touchstart", touchStart);
      window.removeEventListener("touchend", touchEnd);
      lenis.destroy();
    };
  }, [path]);
  return null;
}
