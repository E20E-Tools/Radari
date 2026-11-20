import { RINGS, type RingId } from "@/lib/radar-types";

/**
 * Pure timing/geometry rules for the Signature radar stage (visual only).
 * Entrance: rings draw inside → out, quadrant tints sweep clockwise, blips pop
 * by ring (Adopt first, Hold last), then labels fade in.
 */
export const INTRO = {
  ringStepMs: 90,
  quadrantStartMs: 380,
  quadrantStepMs: 110,
  blipStartMs: 760,
  blipStepMs: 25,
  /** Keeps the whole entrance near 1.6 s even for large radars. */
  blipMaxStaggerMs: 620,
  labelStartMs: 1300,
  totalMs: 1650,
} as const;

/** Entrance delay per blip: ordered by ring, then by the stable blip order; 25 ms apart, capped. */
export function blipIntroDelays(
  blips: { item: { id: string; ring: RingId } }[],
): Map<string, number> {
  const ordered = [...blips]
    .map((b, i) => ({ id: b.item.id, ring: Math.max(0, RINGS.indexOf(b.item.ring)), i }))
    .sort((a, b) => a.ring - b.ring || a.i - b.i);
  const out = new Map<string, number>();
  ordered.forEach((b, k) => {
    out.set(b.id, INTRO.blipStartMs + Math.min(k * INTRO.blipStepMs, INTRO.blipMaxStaggerMs));
  });
  return out;
}

/**
 * Hover magnet: blips within `radius` of the hovered blip move away by up to
 * `max` units (closer = further) and are marked as near so they can dim.
 */
export function repelOffsets(
  blips: { item: { id: string }; x: number; y: number }[],
  hoveredId: string | null,
  radius = 46,
  max = 5,
): Map<string, { dx: number; dy: number }> {
  const out = new Map<string, { dx: number; dy: number }>();
  if (!hoveredId) return out;
  const h = blips.find((b) => b.item.id === hoveredId);
  if (!h) return out;
  for (const b of blips) {
    if (b === h) continue;
    const vx = b.x - h.x;
    const vy = b.y - h.y;
    const d = Math.hypot(vx, vy);
    if (d >= radius) continue;
    const push = max * (1 - d / radius);
    const ux = d > 0.001 ? vx / d : 1;
    const uy = d > 0.001 ? vy / d : 0;
    out.set(b.item.id, {
      dx: Math.round(ux * push * 100) / 100,
      dy: Math.round(uy * push * 100) / 100,
    });
  }
  return out;
}

/** Ring counts in ring order (telemetry panels). */
export function ringCounts(blips: { item: { ring: RingId } }[]): Record<RingId, number> {
  const out = { adopt: 0, trial: 0, assess: 0, hold: 0 } as Record<RingId, number>;
  for (const b of blips) out[b.item.ring] = (out[b.item.ring] ?? 0) + 1;
  return out;
}
