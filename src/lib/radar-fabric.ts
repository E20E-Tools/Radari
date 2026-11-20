import { R_MAX, RING_OUTER } from "@/lib/radar-geometry";
import type { MotionLevel } from "@/lib/design-theme";

/**
 * Pure rules for the Data Fabric thread field (visual only). Threads flow from
 * the outer Hold ring toward the Adopt centre and slow down near ring
 * boundaries, so the rings read as denser woven bands.
 */
export const THREAD_CAP: Record<MotionLevel, number> = { low: 400, medium: 900, high: 1600 };

/** Thread count by intensity; phones always use the low budget. */
export function threadCount(level: MotionLevel, narrow: boolean): number {
  return narrow ? THREAD_CAP.low : THREAD_CAP[level];
}

/** Ring boundaries (including the outer edge) that threads bunch up around. */
const BOUNDS = RING_OUTER;
const BAND = 11;

/** Inward speed factor at radius r: ~0.3 on a ring boundary, 1 between rings. */
export function flowSpeed(r: number): number {
  let d = Infinity;
  for (const b of BOUNDS) d = Math.min(d, Math.abs(r - b));
  const k = Math.min(1, d / BAND);
  return 0.3 + 0.7 * k * k * (3 - 2 * k);
}

/** 0 at the centre (value) → 1 at the outer rim (Hold); clamped. */
export function journey(r: number): number {
  return Math.max(0, Math.min(1, r / R_MAX));
}

/**
 * Hover ripple: radial push (viewBox units) for a point `d` units from the
 * hovered node, `age` ms after the hover began. Bends away, then settles.
 */
export function ripplePush(d: number, age: number): number {
  if (age < 0 || age > 1400 || d > 80) return 0;
  const settle = Math.exp(-age / 420);
  return 11 * Math.exp(-d / 28) * Math.cos(age / 160 - d / 18) * settle;
}

type MeshBlip = { x: number; y: number; item: { id: string; quadrant: string } };

/**
 * Fabric mesh: each node links to its `k` nearest neighbours in the same
 * quadrant (deduplicated). Computed once per blip set.
 */
export function fabricMesh<T extends MeshBlip>(blips: readonly T[], k = 2, max = 260): [T, T][] {
  const byQ = new Map<string, T[]>();
  for (const b of blips) {
    const list = byQ.get(b.item.quadrant);
    if (list) list.push(b);
    else byQ.set(b.item.quadrant, [b]);
  }
  const seen = new Set<string>();
  const out: [T, T][] = [];
  for (const list of byQ.values()) {
    for (const b of list) {
      const near = list
        .filter((o) => o !== b)
        .map((o) => ({ o, d: Math.hypot(o.x - b.x, o.y - b.y) }))
        .sort((p, q) => p.d - q.d)
        .slice(0, k);
      for (const { o } of near) {
        const key = [b.item.id, o.item.id].sort().join("|");
        if (seen.has(key)) continue;
        seen.add(key);
        out.push([b, o]);
        if (out.length >= max) return out;
      }
    }
  }
  return out;
}

/** Gently curved filament between two nodes (quadratic, bowed toward the centre). */
export function filamentPath(a: { x: number; y: number }, b: { x: number; y: number }): string {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const cx = mx * 0.86;
  const cy = my * 0.86;
  return `M${a.x.toFixed(1)},${a.y.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}`;
}
