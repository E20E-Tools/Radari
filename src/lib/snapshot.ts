import type { RadarItem, RingId } from "@/lib/radar-types";

/** Ring each item was in on a given date, based on its history (falls back to current ring). */
export function snapshotAt(items: RadarItem[], date: string): RadarItem[] {
  return items
    .map((i) => {
      const past = [...i.history]
        .filter((h) => h.date <= date)
        .sort((a, b) => a.date.localeCompare(b.date));
      if (i.history.length && !past.length) return null;
      const ring: RingId = past.length ? past[past.length - 1]!.ring : i.ring;
      return { ...i, ring, pos: undefined };
    })
    .filter((i): i is NonNullable<typeof i> => i !== null) as RadarItem[];
}
