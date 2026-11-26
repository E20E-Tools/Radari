import { useMemo } from "react";
import { useRadarStore } from "@/lib/radar-store";
import { RINGS, type Category, type RadarItem, type RingId } from "@/lib/radar-types";
import { R_MAX, RING_OUTER, plotBlips, type PlottedBlip } from "./radar-plot";

export { R_MAX, RING_OUTER, hash, plotBlips, sectorStart, type PlottedBlip } from "./radar-plot";

/** Drawing window: measured tight to the drawn content (circle ±240, labels to x≈307, sweep glow to r≈256). */
export const VB = { x: -306, y: -260, w: 630, h: 520 };

/** Given a point, find the ring and category it falls in. */
export function locate(
  x: number,
  y: number,
  categories: Category[],
): { ring: RingId; quadrant: string } {
  const r = Math.hypot(x, y);
  let ringIdx = RING_OUTER.findIndex((o) => r <= o);
  if (ringIdx < 0) ringIdx = RINGS.length - 1;
  const n = Math.max(1, categories.length);
  const deg = ((((Math.atan2(y, x) * 180) / Math.PI + 90) % 360) + 360) % 360;
  const qIdx = Math.min(n - 1, Math.floor(deg / (360 / n)));
  return { ring: RINGS[ringIdx] ?? "hold", quadrant: categories[qIdx]?.id ?? "" };
}

export function clampToRadar(x: number, y: number) {
  const r = Math.hypot(x, y);
  const max = R_MAX - 6;
  if (r <= max) return { x, y };
  return { x: (x / r) * max, y: (y / r) * max };
}

export function useBlips(items: RadarItem[], frozenCategories?: { id: string }[]): PlottedBlip[] {
  const { categories: liveCategories } = useRadarStore();
  const categories = frozenCategories ?? liveCategories;
  return useMemo(() => plotBlips(items, categories), [items, categories]);
}
