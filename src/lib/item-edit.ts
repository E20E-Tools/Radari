import { validateItemFields } from "./item-field-rules";
import type { RadarItem } from "./radar-types";

/** Preserve the complete draft; only a ring move appends to its existing timeline. */
export function prepareItemEdit(draft: RadarItem, original: RadarItem, reason: string) {
  const cleanReason = reason.trim().slice(0, 300);
  const movedRing = original.ring !== draft.ring;
  const moved = movedRing || original.quadrant !== draft.quadrant;
  const item: RadarItem = {
    ...draft,
    id: original.id,
    name: draft.name.trim(),
    pos: moved ? undefined : draft.pos,
    history: movedRing
      ? [
          ...original.history,
          {
            date: new Date().toISOString().slice(0, 10),
            ring: draft.ring,
            note: cleanReason,
          },
        ]
      : original.history,
  };
  const errors = validateItemFields(item);
  if (!item.name) errors.unshift("A technology name is required.");
  if (moved && !cleanReason) errors.unshift("A reason for the ring or section move is required.");
  return { item, reason: cleanReason, errors };
}
