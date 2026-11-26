import { RINGS, type RadarItem } from "./radar-types";

/** Radar drawing constants (SVG units). Shared by the live chart and the PDF report. */
export const R_MAX = 240;
export const RING_OUTER = [70, 125, 182, R_MAX];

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

export interface PlottedBlip {
  item: RadarItem;
  x: number;
  y: number;
  index: number;
}

/**
 * Pure blip placement (no React, no store): the same positions the live radar shows, so the
 * PDF report and the server job draw an identical picture.
 */
export function plotBlips(
  items: RadarItem[],
  categories: readonly { id: string }[],
): PlottedBlip[] {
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
}
