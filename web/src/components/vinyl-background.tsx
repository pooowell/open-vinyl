"use client";

import { motion, useAnimationFrame, useMotionValue, useReducedMotion, useScroll, useSpring } from "motion/react";
import { useRef } from "react";

const IDLE_DEG_PER_SEC = 4;   // slow spin while the page sits still
const SCROLL_DEG_PER_PX = 0.3; // scrolling turns the record, like a hand on the platter

/**
 * A record behind the page. It turns slowly on its own and with the scroll. The light (sheen) stays
 * put while the disc turns underneath it, the way it looks on a real turntable. Drawn in SVG + CSS
 * so it's sharp at any size; off (static) with reduced motion.
 */
export function VinylBackground() {
  const reduce = useReducedMotion();
  const { scrollY } = useScroll();
  const scroll = useSpring(scrollY, { stiffness: 60, damping: 20, mass: 0.6 });
  const rotate = useMotionValue(0);
  const idle = useRef(0);

  useAnimationFrame((_, delta) => {
    if (reduce) return;
    idle.current += (delta / 1000) * IDLE_DEG_PER_SEC;
    rotate.set(idle.current + scroll.get() * SCROLL_DEG_PER_PX);
  });

  return (
    <div className="vinyl-bg" aria-hidden="true">
      <div className="vinyl-disc">
        <motion.div className="vinyl-spin" style={{ rotate }}>
          <div className="vinyl-grooves" />
          <svg viewBox="0 0 1000 1000" className="absolute inset-0 h-full w-full">
            <defs>
              <path id="ov-label-path" d="M 500 500 m -128 0 a 128 128 0 1 1 256 0 a 128 128 0 1 1 -256 0" />
            </defs>
            {/* gaps between tracks: slightly smoother bands */}
            {[455, 405, 372, 330, 290, 262].map((r) => (
              <circle key={r} cx="500" cy="500" r={r} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="3" />
            ))}
            {/* run-out area and label */}
            <circle cx="500" cy="500" r="200" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
            <circle cx="500" cy="500" r="165" fill="#141414" stroke="rgba(255,255,255,0.12)" strokeWidth="1.5" />
            <circle cx="500" cy="500" r="100" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
            <text fill="rgba(255,255,255,0.2)" fontSize="15" letterSpacing="3"
                  style={{ fontFamily: "var(--font-geist-mono), monospace" }}>
              <textPath href="#ov-label-path">OPEN VINYL · SIDE A · 33⅓ RPM · OPEN VINYL · SIDE A · 33⅓ RPM ·</textPath>
            </text>
            <text x="500" y="565" textAnchor="middle" fill="rgba(255,255,255,0.15)" fontSize="16" letterSpacing="4"
                  style={{ fontFamily: "var(--font-geist-mono), monospace" }}>OV-001 · STEREO</text>
            {/* spindle hole */}
            <circle cx="500" cy="500" r="11" fill="#000" stroke="rgba(255,255,255,0.2)" strokeWidth="1.5" />
          </svg>
        </motion.div>
        <div className="vinyl-sheen" />
      </div>
    </div>
  );
}
