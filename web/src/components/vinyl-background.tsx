"use client";

import {
  type MotionValue, motion, useAnimationFrame, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform,
} from "motion/react";
import { useRef } from "react";

const IDLE_DEG_PER_SEC = 5;    // slow spin while the page sits still
const SCROLL_DEG_PER_PX = 0.3; // scrolling turns the records, like a hand on the platter

/**
 * Records of different sizes scattered over the whole background. Positions are fixed (no randomness, so
 * the server and browser render the same thing). x/y are the centre in % of the screen, size in vmax,
 * speed multiplies the shared spin (negative turns the other way), start offsets the label.
 */
const RECORDS = [
  { x: 50, y: 34, size: 62, speed: 1, start: 0 },
  { x: 6, y: 10, size: 30, speed: -1.3, start: 40 },
  { x: 93, y: 16, size: 22, speed: 1.6, start: 200 },
  { x: 14, y: 72, size: 36, speed: 0.8, start: 120 },
  { x: 88, y: 70, size: 42, speed: -0.9, start: 300 },
  { x: 33, y: 100, size: 18, speed: 2, start: 80 },
  { x: 70, y: 98, size: 26, speed: -1.5, start: 250 },
  { x: 76, y: 44, size: 12, speed: 2.4, start: 10 },
  { x: 26, y: 40, size: 10, speed: -2.2, start: 170 },
  { x: 58, y: 6, size: 9, speed: 2.8, start: 60 },
] as const;

export function VinylBackground() {
  const reduce = useReducedMotion();
  const { scrollY } = useScroll();
  const scroll = useSpring(scrollY, { stiffness: 60, damping: 20, mass: 0.6 });
  const turn = useMotionValue(0);
  const idle = useRef(0);

  useAnimationFrame((_, delta) => {
    if (reduce) return;
    idle.current += (delta / 1000) * IDLE_DEG_PER_SEC;
    turn.set(idle.current + scroll.get() * SCROLL_DEG_PER_PX);
  });

  return (
    <div className="vinyl-bg" aria-hidden="true">
      {RECORDS.map((r, i) => <Record key={i} {...r} turn={turn} />)}
    </div>
  );
}

function Record({ x, y, size, speed, start, turn }:
  { x: number; y: number; size: number; speed: number; start: number; turn: MotionValue<number> }) {
  const rotate = useTransform(turn, (t) => start + t * speed);
  return (
    <div className="vinyl-disc" style={{ left: `${x}%`, top: `${y}%`, width: `${size}vmax` }}>
      <motion.div className="vinyl-spin" style={{ rotate }}>
        <div className="vinyl-grooves" />
        <svg viewBox="0 0 1000 1000" className="absolute inset-0 h-full w-full">
          <defs>
            <path id="ov-label-path" d="M 500 500 m -128 0 a 128 128 0 1 1 256 0 a 128 128 0 1 1 -256 0" />
          </defs>
          {/* gaps between tracks */}
          {[455, 405, 372, 330, 290, 262].map((g) => (
            <circle key={g} cx="500" cy="500" r={g} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="3" />
          ))}
          <circle cx="500" cy="500" r="200" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
          {/* label */}
          <circle cx="500" cy="500" r="165" fill="#141414" stroke="rgba(255,255,255,0.12)" strokeWidth="1.5" />
          <circle cx="500" cy="500" r="100" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
          <text fill="rgba(255,255,255,0.22)" fontSize="15" letterSpacing="3"
                style={{ fontFamily: "var(--font-geist-mono), monospace" }}>
            <textPath href="#ov-label-path">OPEN VINYL · SIDE A · 33⅓ RPM · OPEN VINYL · SIDE A · 33⅓ RPM ·</textPath>
          </text>
          <text x="500" y="565" textAnchor="middle" fill="rgba(255,255,255,0.16)" fontSize="16" letterSpacing="4"
                style={{ fontFamily: "var(--font-geist-mono), monospace" }}>OV-001 · STEREO</text>
          <circle cx="500" cy="500" r="11" fill="#000" stroke="rgba(255,255,255,0.2)" strokeWidth="1.5" />
        </svg>
      </motion.div>
      <div className="vinyl-sheen" />
    </div>
  );
}
