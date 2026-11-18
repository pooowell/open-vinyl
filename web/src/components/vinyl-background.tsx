"use client";

import {
  type MotionValue, motion, useAnimationFrame, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform,
} from "motion/react";
import { useRef } from "react";

const IDLE_DEG_PER_SEC = 6;    // slow spin while the page sits still
const SCROLL_DEG_PER_PX = 0.3; // scrolling turns the records, like a hand on the platter

/**
 * Records packed edge to edge over the whole background (biggest first, smaller ones filling the gaps). Drawn in one SVG (1600×1000, cropped to
 * fill the screen) so the spacing holds at any screen shape. Each entry: [x, y, radius, speed, start];
 * speed multiplies the shared spin (negative turns the other way). Fixed values, generated once, so the
 * server and the browser render the same thing.
 */
const RECORDS: readonly (readonly [number, number, number, number, number])[] = [
  [823, -41, 153, -1.24, 148],
  [1555, 21, 152, 1.1, 117],
  [7, 649, 152, 0.77, 274],
  [1588, 940, 151, -1.27, 53],
  [957, 987, 151, 2.06, 358],
  [1258, 1052, 151, -0.78, 55],
  [717, 569, 150, 1.32, 300],
  [257, 849, 150, 1.61, 95],
  [90, 274, 150, -1.46, 355],
  [1035, 610, 150, 2.14, 334],
  [36, -34, 150, -1.56, 237],
  [440, -70, 150, -1.33, 142],
  [601, 1027, 150, -0.94, 26],
  [1252, 61, 150, -1.73, 5],
  [501, 266, 150, -0.72, 106],
  [1508, 490, 150, -2.09, 35],
  [-36, 1026, 150, -1.4, 314],
  [1018, 293, 150, -1.04, 311],
  [1328, 735, 150, 1.51, 97],
  [298, 549, 120, 0.85, 159],
  [755, 824, 101, -0.98, 348],
  [765, 320, 100, -0.88, 42],
  [1281, 317, 96, -1.68, 312],
  [495, 757, 95, -1.94, 182],
  [1624, 270, 95, 1.83, 149],
  [286, 111, 76, 0.92, 198],
  [1450, 262, 76, 0.71, 113],
  [1627, 691, 76, -1.91, 222],
  [1263, 514, 75, -1.04, 276],
  [628, 61, 62, 2.12, 237],
  [1119, 837, 61, -1.59, 225],
  [389, 1024, 59, -1.0, 161],
  [1027, 60, 59, 1.25, 7],
  [296, 325, 59, -0.78, 269],
  [715, 153, 58, 1.97, 135],
  [511, 516, 58, 0.78, 190],
  [908, 778, 55, 1.32, 42],
  [828, 187, 44, -0.72, 247],
  [1172, 423, 46, 1.0, 178],
  [-17, 446, 46, 1.95, 238],
  [56, 842, 44, -1.5, 290],
  [112, 475, 45, -1.38, 59],
  [870, 426, 45, -1.92, 235],
  [246, -6, 44, -0.69, 76],
  [448, 901, 44, -1.04, 200],
  [469, 613, 44, 0.62, 292],
  [1531, 757, 37, 1.0, 349],
  [631, 742, 38, -0.98, 33],
  [286, 227, 36, 1.89, 233],
  [427, 454, 37, 1.09, 242],
  [371, 697, 36, -2.14, 278],
  [862, 690, 35, -0.6, 190],
  [1015, 797, 35, 2.2, 299],
  [579, 440, 35, -1.76, 311],
  [167, 103, 34, -1.71, 291],
  [1414, 155, 33, -1.75, 320],
  [166, 1013, 34, 1.64, 185],
  [1401, 925, 33, -1.18, 152],
  [223, 411, 34, -0.79, 103],
  [1515, 682, 33, -1.47, 191],
  [366, 396, 34, -1.1, 33],
  [900, 132, 33, -1.35, 81],
  [619, 842, 32, -2.16, 116],
  [639, 390, 32, -1.38, 86],
  [546, 641, 28, -1.16, 100],
  [542, 89, 25, 2.07, 298],
  [1353, 210, 27, 1.17, 48],
  [1187, 231, 27, 1.58, 157],
  [1085, -6, 25, -2.01, 61],
  [770, 956, 26, 1.22, 279],
  [216, 672, 24, -0.65, 263],
  [1145, 751, 25, 1.77, 279],
  [944, 455, 25, -1.81, 356],
  [887, 510, 25, -1.49, 144],
  [1217, 875, 25, -1.61, 30],
  [1331, 437, 24, -1.67, 39],
  [391, 126, 25, 0.74, 22],
  [195, 44, 24, 1.75, 218],
  [630, 146, 20, -0.7, 48],
  [175, 444, 21, 2.02, 177],
  [1210, 605, 22, 1.8, 132],
  [413, 657, 19, -1.62, 341],
  [1102, 448, 22, -1.8, 175],
  [342, 194, 21, 0.66, 332],
  [1162, 491, 19, -1.57, 270],
  [1172, 901, 19, 0.96, 257],
  [282, 405, 19, -1.23, 136],
  [1424, 1001, 19, 1.05, 354],
  [1523, 196, 19, -0.77, 121],
  [1123, 935, 19, -1.44, 154],
  [1391, 360, 19, 1.86, 32],
  [779, 1004, 19, -1.51, 289],
  [45, 475, 19, -0.99, 160],
  [680, 226, 19, -0.74, 350],
  [944, 99, 19, -1.12, 60],
  [156, 533, 19, 1.2, 157],
  [1095, 133, 19, 0.96, 31],
  [588, 684, 19, 1.64, 6],
  [-9, 133, 19, -1.18, 220],
  [439, 102, 19, 2.06, 248],
  [560, 855, 19, 0.98, 157],
  [128, 971, 19, 1.11, 72],
  [544, 589, 19, -1.15, 42]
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
