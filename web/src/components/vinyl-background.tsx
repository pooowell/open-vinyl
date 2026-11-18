"use client";

import {
  type MotionValue, motion, useAnimationFrame, useInView, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform,
} from "motion/react";
import { useRef } from "react";

const IDLE_DEG_PER_SEC = 5;    // slow spin while the page sits still
const SCROLL_DEG_PER_PX = 0.3; // scrolling turns the records, like a hand on the platter

/**
 * Records packed edge to edge over the whole background, none overlapping. They're laid out on a
 * 1600×1000 board that's scaled to cover the screen (like background-size: cover), so the packing
 * holds at any screen shape. Each entry: [x, y, radius, speed, start] in board units; speed multiplies
 * the shared spin (negative turns the other way). Fixed values, so server and browser render the same.
 */
const RECORDS: readonly (readonly [number, number, number, number, number])[] = [
  [1019, 786, 239, -1.42, 127],
  [110, 463, 233, -0.92, 52],
  [932, -76, 233, -0.95, 93],
  [1543, 815, 232, -1.34, 36],
  [134, -90, 232, -0.73, 110],
  [1621, 104, 231, -0.82, 101],
  [273, 1022, 232, -1.56, 196],
  [540, 186, 234, 1.52, 178],
  [1189, 337, 195, 1.38, 221],
  [564, 637, 185, -0.7, 219],
  [690, 1048, 153, 1.29, 83],
  [865, 360, 121, -0.98, 311],
  [-13, 799, 120, -0.58, 108],
  [1538, 450, 120, 0.95, 100],
  [1309, -36, 102, -1.21, 194],
  [1272, 1026, 105, 0.72, 254],
  [1296, 625, 75, 1.55, 221],
  [301, 712, 75, 0.76, 9],
  [1187, 78, 60, 1.05, 110],
  [-4, 172, 60, 1.37, 108],
  [809, 537, 60, 1.05, 181],
  [719, 832, 60, -1.19, 313],
  [-23, 986, 62, 1.25, 138],
  [539, 890, 60, -1.59, 159]
];

export function VinylBackground() {
  const reduce = useReducedMotion();
  const { scrollY } = useScroll();
  const scroll = useSpring(scrollY, { stiffness: 60, damping: 20, mass: 0.6 });
  const turn = useMotionValue(0);
  const idle = useRef(0);
  const ref = useRef<HTMLDivElement>(null);
  const visible = useInView(ref); // no work at all while the hero is off screen

  useAnimationFrame((_, delta) => {
    if (reduce || !visible) return;
    idle.current += (delta / 1000) * IDLE_DEG_PER_SEC;
    turn.set(idle.current + scroll.get() * SCROLL_DEG_PER_PX);
  });

  return (
    <div ref={ref} className="vinyl-bg" aria-hidden="true">
      <div className="vinyl-board">
        {RECORDS.map(([x, y, r, speed, start], i) => (
          <Record key={i} x={x} y={y} r={r} speed={speed} start={start} turn={turn} />
        ))}
      </div>
    </div>
  );
}

function Record({ x, y, r, speed, start, turn }:
  { x: number; y: number; r: number; speed: number; start: number; turn: MotionValue<number> }) {
  const rotate = useTransform(turn, (t) => start + t * speed);
  return (
    <div className="vinyl-disc" style={{ left: `${x / 16}%`, top: `${y / 10}%`, width: `${(r * 2) / 16}%` }}>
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
