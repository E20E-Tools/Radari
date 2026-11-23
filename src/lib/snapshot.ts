import type { RadarItem, RingId } from "@/lib/radar-types";
import { historyDay } from "./history-date";

/** Ring each item was in on a given date, based on its history (falls back to current ring). */
export function snapshotAt(items: RadarItem[], date: string): RadarItem[] {
  return items
    .map((i) => {
      // Month-only dates (first import) count as the first of the month.
      const past = [...i.history]
        .map((h) => ({ h, day: historyDay(h.date) }))
        .filter((x) => x.day !== null && x.day <= date)
        .sort((a, b) => a.day!.localeCompare(b.day!))
        .map((x) => x.h);
      if (i.history.length && !past.length) return null;
      const ring: RingId = past.length ? past[past.length - 1]!.ring : i.ring;
      return { ...i, ring, pos: undefined };
    })
    .filter((i): i is NonNullable<typeof i> => i !== null) as RadarItem[];
}
