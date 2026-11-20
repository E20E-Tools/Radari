import { RINGS, type HistoryEntry, type RingId } from "@/lib/radar-types";
import { RING_OUTER } from "@/lib/radar-geometry";

/**
 * Pure helpers for the Chronos "momentum" visuals. Visual only: they read the
 * ring and history already loaded in the browser and never change data.
 */
type MomentumItem = { ring: RingId; history?: readonly HistoryEntry[] | undefined };
export type MoveKind = "moved-in" | "moved-out";

const ringIdx = (r: RingId) => Math.max(0, RINGS.indexOf(r));

/** History oldest → newest; entries with unknown rings are ignored. */
function ordered(history: readonly HistoryEntry[] | undefined): HistoryEntry[] {
  return [...(history ?? [])]
    .filter((h) => RINGS.includes(h.ring))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/**
 * Ring a moved technology came from: the most recent different ring in its
 * history when it agrees with the move direction, otherwise the adjacent ring
 * (outer for moved in, inner for moved out). Null when no such ring exists.
 */
export function trailOriginRing(item: MomentumItem, move: MoveKind): RingId | null {
  const cur = ringIdx(item.ring);
  const past = ordered(item.history).reverse();
  for (const h of past) {
    const i = ringIdx(h.ring);
    if (i === cur) continue;
    if (move === "moved-in" ? i > cur : i < cur) return h.ring;
    break;
  }
  const j = move === "moved-in" ? cur + 1 : cur - 1;
  return j >= 0 && j < RINGS.length ? RINGS[j]! : null;
}

/** Ring sequence (oldest → newest, consecutive duplicates merged), ending at the current ring. */
export function ringJourney(item: MomentumItem, max = 4): { ring: RingId; date?: string }[] {
  const out: { ring: RingId; date?: string }[] = [];
  for (const h of ordered(item.history)) {
    if (out.at(-1)?.ring !== h.ring) out.push({ ring: h.ring, date: h.date });
  }
  if (out.at(-1)?.ring !== item.ring) out.push({ ring: item.ring });
  return out.slice(-max);
}

/** Radius in the middle of a ring band (radar units). */
export function ringMid(ring: RingId): number {
  const i = ringIdx(ring);
  const inner = i === 0 ? 0 : (RING_OUTER[i - 1] ?? 0);
  return (inner + (RING_OUTER[i] ?? 0)) / 2;
}

export interface Trail {
  /** Comet tail start (origin ring) and head (stops short of the blip). */
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x1: number;
  y1: number;
}

/** Short curved arc from the origin ring to the blip: radial with a slight angular curve. */
export function momentumTrail(
  bx: number,
  by: number,
  origin: RingId,
  bend: number,
  gap = 9,
): Trail | null {
  const r1 = Math.hypot(bx, by);
  const th = Math.atan2(by, bx);
  const r0 = ringMid(origin);
  if (!Number.isFinite(r1) || Math.abs(r0 - r1) < gap * 1.5) return null;
  const x0 = Math.cos(th + bend) * r0;
  const y0 = Math.sin(th + bend) * r0;
  const rm = (r0 + r1) / 2;
  const cx = Math.cos(th + bend * 0.2) * rm;
  const cy = Math.sin(th + bend * 0.2) * rm;
  // Head stops `gap` units before the blip, along the direction it arrives from.
  const dx = cx - bx;
  const dy = cy - by;
  const d = Math.hypot(dx, dy) || 1;
  return { x0, y0, cx, cy, x1: bx + (dx / d) * gap, y1: by + (dy / d) * gap };
}
