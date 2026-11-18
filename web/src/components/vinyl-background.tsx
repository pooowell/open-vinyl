"use client";

import {
  type MotionValue, motion, useAnimationFrame, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform,
} from "motion/react";
import { useRef } from "react";

const IDLE_DEG_PER_SEC = 6;    // slow spin while the page sits still
const SCROLL_DEG_PER_PX = 0.3; // scrolling turns the records, like a hand on the platter

/**
 * Records scattered over the whole background, none touching. Drawn in one SVG (1600×1000, cropped to
 * fill the screen) so the spacing holds at any screen shape. Each entry: [x, y, radius, speed, start];
 * speed multiplies the shared spin (negative turns the other way). Fixed values, generated once, so the
 * server and the browser render the same thing.
 */
const RECORDS: readonly (readonly [number, number, number, number, number])[] = [
  [497, 109, 150, -0.72, 274],
  [108, 591, 130, -0.66, 222],
  [887, 17, 120, -2.12, 322],
  [1015, 987, 110, 0.68, 113],
  [40, 886, 95, 1.27, 276],
  [159, 294, 95, -0.76, 292],
  [1033, 363, 95, -1.5, 316],
  [680, 302, 80, 1.18, 127],
  [1290, 712, 80, -0.73, 153],
  [1599, 94, 80, 0.86, 175],
  [1425, 302, 80, 1.55, 296],
  [1294, 41, 80, -2.11, 242],
  [1126, 42, 65, 1.64, 348],
  [611, 677, 65, -2.11, 181],
  [252, 97, 65, -0.95, 147],
  [620, 891, 65, -0.87, 205],
  [1327, 883, 65, 1.73, 183],
  [1544, 663, 65, -1.33, 348],
  [61, -26, 65, -1.46, 186],
  [1589, 479, 65, 0.74, 52],
  [765, 700, 50, -0.93, 270],
  [469, 649, 50, -1.71, 133],
  [830, 925, 50, 1.84, 272],
  [868, 503, 50, -1.58, 99],
  [1193, 216, 50, 1.17, 14],
  [1603, 802, 50, 1.01, 354],
  [1056, 616, 50, 1.65, 179],
  [329, 501, 50, 1.01, 214],
  [978, 787, 50, -0.88, 242],
  [1446, 46, 50, 1.58, 258],
  [973, 190, 38, 1.32, 273],
  [1301, 508, 38, -1.72, 132],
  [1489, 905, 38, -1.94, 70],
  [350, 713, 38, 1.14, 100],
  [611, 518, 38, 1.42, 32],
  [357, 888, 38, -1.02, 20],
  [440, 809, 38, -1.28, 37],
  [1565, 255, 38, -0.92, 159],
  [1295, 1010, 38, -0.62, 258],
  [380, 287, 38, 0.9, 137],
  [1553, 987, 38, 0.99, 158],
  [238, 905, 38, 1.82, 253],
  [36, 122, 38, 2.14, 192],
  [1099, 775, 38, -0.72, 75],
  [452, 465, 28, -2.19, 281],
  [312, 989, 28, 0.63, 234],
  [526, 321, 28, 1.94, 61],
  [683, 18, 28, 2.06, 283],
  [880, 724, 28, -2.09, 210],
  [1188, 987, 28, 1.25, 122],
  [1459, 497, 28, -1.32, 170],
  [1428, 755, 28, 1.21, 268],
  [1209, 498, 28, 0.8, 257],
  [847, 797, 28, -0.75, 127],
  [748, 448, 28, -0.96, 77],
  [731, 553, 28, -0.6, 64],
  [537, 419, 28, 0.92, 149],
  [293, 217, 28, 2.06, 28]
];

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
      <svg viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" className="h-full w-full">
        {RECORDS.map(([x, y, r, speed, start], i) => (
          <Record key={i} x={x} y={y} r={r} speed={speed} start={start} turn={turn} />
        ))}
      </svg>
    </div>
  );
}

/** A simple record: disc, a few grooves, label, spindle, and one notch on the label so the turn shows. */
function Record({ x, y, r, speed, start, turn }:
  { x: number; y: number; r: number; speed: number; start: number; turn: MotionValue<number> }) {
  const rotate = useTransform(turn, (t) => start + t * speed);
  return (
    <g transform={`translate(${x} ${y})`}>
      <motion.g style={{ rotate }}>
        <circle r={r} fill="#0b0b0b" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
        {[0.86, 0.72, 0.58].map((f) => (
          <circle key={f} r={r * f} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="1" />
        ))}
        <circle r={r * 0.34} fill="#1a1a1a" />
        <rect x={-r * 0.04} y={-r * 0.3} width={r * 0.08} height={r * 0.12} rx={r * 0.02} fill="rgba(255,255,255,0.28)" />
        <circle r={Math.max(2, r * 0.05)} fill="#000" />
      </motion.g>
    </g>
  );
}
