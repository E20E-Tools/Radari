import type { RadarItem, RingId } from "./radar-types";

/** Advice is deliberately absent: only a human-selected ring and reason prepare a move. */
export function prepareRingMove(item: RadarItem, ring: RingId, reason: string, date: string) {
  const note = reason.trim().slice(0, 300);
  if (ring === item.ring || note.length < 5) return null;
  return {
    reason: note,
    item: {
      ...item,
      ring,
      pos: undefined,
      history: [...(item.history ?? []), { date, ring, note }],
    },
  };
}
