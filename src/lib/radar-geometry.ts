import { useMemo } from "react";
import { useRadarStore } from "@/lib/radar-store";
import { RINGS, type Category, type RadarItem, type RingId } from "@/lib/radar-types";

export const R_MAX = 240;
export const RING_OUTER = [70, 125, 182, R_MAX];

/** Drawing window: measured tight to the drawn content (circle ±240, labels to x≈307, sweep glow to r≈256). */
export const VB = { x: -306, y: -260, w: 630, h: 520 };

export function hash(str: string) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/** Sector start angle (degrees, screen coords, clockwise, first sector starts at top). */
export function sectorStart(idx: number, n: number) {
  return -90 + (idx * 360) / n;
}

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

export interface PlottedBlip {
  item: RadarItem;
  x: number;
  y: number;
  index: number;
}

export function useBlips(items: RadarItem[], frozenCategories?: { id: string }[]): PlottedBlip[] {
  const { categories: liveCategories } = useRadarStore();
  const categories = frozenCategories ?? liveCategories;
  return useMemo(() => {
    const n = Math.max(1, categories.length);
    const span = 360 / n;
    const ordered = [...items].sort((a, b) => a.id.localeCompare(b.id));
    const round = (v: number) => Math.round(v * 100) / 100;
    return ordered.map((item, i) => {
      if (item.pos) return { item, x: round(item.pos.x), y: round(item.pos.y), index: i + 1 };
      const ringIdx = Math.max(0, RINGS.indexOf(item.ring));
      const inner = ringIdx === 0 ? 18 : (RING_OUTER[ringIdx - 1] ?? 18);
      const outer = RING_OUTER[ringIdx] ?? R_MAX;
      const h = hash(item.id);
      const tAngle = 0.12 + ((h % 1000) / 1000) * 0.76;
      const tRad = 0.22 + (((h >> 10) % 1000) / 1000) * 0.62;
      const qIdx = Math.max(
        0,
        categories.findIndex((c) => c.id === item.quadrant),
      );
      const angle = (sectorStart(qIdx, n) + tAngle * span) * (Math.PI / 180);
      const radius = inner + (outer - inner) * tRad;
      return {
        item,
        x: round(Math.cos(angle) * radius),
        y: round(Math.sin(angle) * radius),
        index: i + 1,
      };
    });
  }, [items, categories]);
}
