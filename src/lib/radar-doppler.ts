import { R_MAX } from "@/lib/radar-geometry";
import type { IndicatorKind } from "@/lib/radar-indicators";

/**
 * Pure rules for the Tech Doppler density heatmap and HUD (visual only).
 */
type DBlip = { x: number; y: number; item: { id: string; quadrant: string; ring: string } };
type Kinds = ReadonlyMap<string, readonly IndicatorKind[]> | undefined;

/** Compass bearing of a point: 0° = north (up), clockwise, whole degrees. */
export function azimuthDeg(x: number, y: number): number {
  const deg = Math.round((Math.atan2(y, x) * 180) / Math.PI + 90);
  return ((deg % 360) + 360) % 360;
}

/** Changed technologies (new / moved) add "turbulence": extra heat. */
export function heatWeight(kinds: readonly IndicatorKind[] | undefined): number {
  return kinds?.some((k) => k === "new" || k === "moved-in" || k === "moved-out") ? 1.7 : 1;
}

export interface DensityGrid {
  size: number;
  /** Half-width of the covered square in viewBox units (grid spans -extent..extent). */
  extent: number;
  data: Float32Array;
  max: number;
}

/** Gaussian kernel density on a size×size grid centred on the radar. */
export function densityGrid(
  blips: readonly DBlip[],
  kinds: Kinds,
  size = 120,
  sigma = 24,
  extent = R_MAX + 8,
): DensityGrid {
  const data = new Float32Array(size * size);
  const cell = (extent * 2) / size;
  const reach = sigma * 3;
  const inv = 1 / (2 * sigma * sigma);
  for (const b of blips) {
    const w = heatWeight(kinds?.get(b.item.id));
    const i0 = Math.max(0, Math.floor((b.x - reach + extent) / cell));
    const i1 = Math.min(size - 1, Math.ceil((b.x + reach + extent) / cell));
    const j0 = Math.max(0, Math.floor((b.y - reach + extent) / cell));
    const j1 = Math.min(size - 1, Math.ceil((b.y + reach + extent) / cell));
    for (let j = j0; j <= j1; j++) {
      const py = -extent + (j + 0.5) * cell - b.y;
      for (let i = i0; i <= i1; i++) {
        const px = -extent + (i + 0.5) * cell - b.x;
        data[j * size + i]! += w * Math.exp(-(px * px + py * py) * inv);
      }
    }
  }
  let max = 0;
  for (let k = 0; k < data.length; k++) if (data[k]! > max) max = data[k]!;
  return { size, extent, data, max };
}

/** Doppler colour ramp: deep blue → green → yellow → orange → red (t in 0..1). */
const STOPS: [number, [number, number, number]][] = [
  [0, [30, 64, 175]],
  [0.3, [34, 197, 94]],
  [0.55, [250, 204, 21]],
  [0.78, [249, 115, 22]],
  [1, [220, 38, 38]],
];
export function heatColor(t: number): [number, number, number] {
  const v = Math.max(0, Math.min(1, t));
  for (let k = 1; k < STOPS.length; k++) {
    const [t1, c1] = STOPS[k]!;
    if (v <= t1) {
      const [t0, c0] = STOPS[k - 1]!;
      const f = (v - t0) / (t1 - t0 || 1);
      return [0, 1, 2].map((i) => Math.round(c0[i]! + (c1[i]! - c0[i]!) * f)) as [
        number,
        number,
        number,
      ];
    }
  }
  return STOPS[STOPS.length - 1]![1];
}

/**
 * Iso-lines of the normalised density at `levels`, as one SVG path in viewBox
 * units (marching squares, one segment per crossing cell).
 */
export function contourPath(g: DensityGrid, levels: readonly number[]): string {
  if (g.max <= 0) return "";
  const { size, extent, data } = g;
  const cell = (extent * 2) / size;
  const v = (i: number, j: number) => data[j * size + i]! / g.max;
  const X = (i: number) => -extent + (i + 0.5) * cell;
  const parts: string[] = [];
  for (const L of levels) {
    for (let j = 0; j < size - 1; j++) {
      for (let i = 0; i < size - 1; i++) {
        const a = v(i, j);
        const b = v(i + 1, j);
        const c = v(i + 1, j + 1);
        const d = v(i, j + 1);
        const pts: [number, number][] = [];
        const edge = (p: number, q: number, x0: number, y0: number, x1: number, y1: number) => {
          if (p < L !== q < L) {
            const f = (L - p) / (q - p);
            pts.push([x0 + (x1 - x0) * f, y0 + (y1 - y0) * f]);
          }
        };
        const x0 = X(i);
        const x1 = X(i + 1);
        const y0 = X(j);
        const y1 = X(j + 1);
        edge(a, b, x0, y0, x1, y0);
        edge(b, c, x1, y0, x1, y1);
        edge(c, d, x1, y1, x0, y1);
        edge(d, a, x0, y1, x0, y0);
        for (let k = 0; k + 1 < pts.length; k += 2) {
          const [p, q] = [pts[k]!, pts[k + 1]!];
          parts.push(
            `M${p[0].toFixed(1)},${p[1].toFixed(1)}L${q[0].toFixed(1)},${q[1].toFixed(1)}`,
          );
        }
      }
    }
  }
  return parts.join("");
}

/**
 * Storm cell around a blip: blips of the same quadrant chained within `link`
 * units. Returns the enclosing circle (with padding) and member ids.
 */
export function stormCell(
  blips: readonly DBlip[],
  id: string,
  link = 46,
): { cx: number; cy: number; r: number; ids: string[] } | null {
  const start = blips.find((b) => b.item.id === id);
  if (!start) return null;
  const pool = blips.filter((b) => b.item.quadrant === start.item.quadrant);
  const cell = [start];
  const seen = new Set([start.item.id]);
  for (let k = 0; k < cell.length; k++) {
    const c = cell[k]!;
    for (const b of pool) {
      if (seen.has(b.item.id)) continue;
      if (Math.hypot(b.x - c.x, b.y - c.y) <= link) {
        seen.add(b.item.id);
        cell.push(b);
      }
    }
  }
  const cx = cell.reduce((s, b) => s + b.x, 0) / cell.length;
  const cy = cell.reduce((s, b) => s + b.y, 0) / cell.length;
  const r = Math.max(...cell.map((b) => Math.hypot(b.x - cx, b.y - cy))) + 14;
  return { cx, cy, r, ids: cell.map((b) => b.item.id) };
}

/**
 * Storm watch: the quadrant with the highest weighted concentration
 * (each technology counts 1, changed ones 1.7). Ties keep `order`. Null when empty.
 */
export function stormWatch(
  blips: readonly DBlip[],
  kinds: Kinds,
  order: readonly string[],
): string | null {
  const score = new Map<string, number>();
  for (const b of blips) {
    score.set(
      b.item.quadrant,
      (score.get(b.item.quadrant) ?? 0) + heatWeight(kinds?.get(b.item.id)),
    );
  }
  let best: string | null = null;
  let bestS = 0;
  const ids = [...order, ...[...score.keys()].filter((q) => !order.includes(q))];
  for (const q of ids) {
    const s = score.get(q) ?? 0;
    if (s > bestS) {
      best = q;
      bestS = s;
    }
  }
  return best;
}
