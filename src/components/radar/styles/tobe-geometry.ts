import { RINGS } from "@/lib/radar-types";
import { R_MAX, RING_OUTER, sectorStart } from "@/lib/radar-geometry";

export const TRAIL_SLICES = 24; // 24 × 5° = the ~120° colour trail behind the sweep
export const pt = (deg: number, r: number): [number, number] => {
  const a = (deg * Math.PI) / 180;
  return [Math.cos(a) * r, Math.sin(a) * r];
};
export const f = (n: number) => n.toFixed(2);

export function slice(a0: number, a1: number, r: number) {
  const [x0, y0] = pt(a0, r);
  const [x1, y1] = pt(a1, r);
  return `M0,0 L${f(x0)},${f(y0)} A${r},${r} 0 0 1 ${f(x1)},${f(y1)} Z`;
}

export function sectorPath(i: number, n: number) {
  if (n === 1)
    return `M${R_MAX},0 A${R_MAX},${R_MAX} 0 1 1 ${-R_MAX},0 A${R_MAX},${R_MAX} 0 1 1 ${R_MAX},0 Z`;
  const a0 = sectorStart(i, n);
  const [x0, y0] = pt(a0, R_MAX);
  const [x1, y1] = pt(a0 + 360 / n, R_MAX);
  return `M0,0 L${f(x0)},${f(y0)} A${R_MAX},${R_MAX} 0 ${360 / n > 180 ? 1 : 0} 1 ${f(x1)},${f(y1)} Z`;
}

/** Ticks every 5° (long every 30°) just outside the radar, like a drafting protractor. */
export const TICKS = Array.from({ length: 72 }, (_, k) => {
  const [x0, y0] = pt(k * 5, R_MAX + 1.5);
  const [x1, y1] = pt(k * 5, R_MAX + (k % 6 === 0 ? 8 : 4));
  return `M${f(x0)},${f(y0)} L${f(x1)},${f(y1)}`;
}).join(" ");

/** Dimension lines along the ring-label axis: arrows to each ring boundary, gap for the label. */
export const DIMENSIONS = RINGS.map((_, i) => {
  const inner = i === 0 ? 0 : (RING_OUTER[i - 1] ?? 0);
  const outer = RING_OUTER[i] ?? R_MAX;
  const mid = (inner + outer) / 2;
  return { inner, outer, mid, first: i === 0 };
});
