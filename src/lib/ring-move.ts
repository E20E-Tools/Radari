import type { RadarItem, RingId } from "./radar-types";
import { HISTORY_LIMIT } from "./item-field-rules";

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
      history: [...(item.history ?? []), { date, ring, note }].slice(-HISTORY_LIMIT),
    },
  };
}

/**
 * A starting point for the move reason, taken from the item's rationale: its first sentence (or
 * the first 300 characters). Only a suggestion; the person edits it before confirming the move.
 */
export function suggestMoveReason(rationale: string | undefined | null): string | null {
  const text = (rationale ?? "").replace(/\s+/g, " ").trim();
  if (text.length < 5) return null;
  const sentence = /^.{5,300}?[.!?](?=\s|$)/.exec(text)?.[0] ?? text;
  const out = sentence.length > 300 ? `${sentence.slice(0, 299).trimEnd()}…` : sentence;
  return out.length >= 5 ? out : null;
}
