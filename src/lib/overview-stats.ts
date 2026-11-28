import { RINGS, type RadarItem, type RingId } from "./radar-types";

/** Days counted for "moved in" on the admin overview. */
export const MOVE_WINDOW_DAYS = 90;

/**
 * Technologies that entered each ring within the window: an entry counts when it is the item's
 * first history entry or its ring differs from the entry before it (notes on the same ring are not
 * moves). History dates are ISO (full or partial), so a string comparison with the cutoff day works.
 */
export function ringMovesIn(
  items: Pick<RadarItem, "history">[],
  now = new Date(),
  days = MOVE_WINDOW_DAYS,
): Record<RingId, number> {
  const cutoff = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  const out = Object.fromEntries(RINGS.map((r) => [r, 0])) as Record<RingId, number>;
  for (const it of items) {
    const h = [...(it.history ?? [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    h.forEach((e, i) => {
      const prev = h[i - 1];
      if (String(e.date) >= cutoff && (!prev || prev.ring !== e.ring) && e.ring in out)
        out[e.ring] += 1;
    });
  }
  return out;
}

/** Technologies per quadrant and ring, in the given quadrant order (unknown quadrants dropped). */
export function ringsByQuadrant(
  items: Pick<RadarItem, "quadrant" | "ring">[],
  quadrantIds: string[],
): { quadrant: string; total: number; rings: Record<RingId, number> }[] {
  return quadrantIds.map((q) => {
    const rings = Object.fromEntries(RINGS.map((r) => [r, 0])) as Record<RingId, number>;
    for (const it of items) if (it.quadrant === q && it.ring in rings) rings[it.ring] += 1;
    return { quadrant: q, total: RINGS.reduce((s, r) => s + rings[r], 0), rings };
  });
}
