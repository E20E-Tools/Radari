import { safeCsvCell } from "./item-field-rules";
import { RINGS, type RadarItem, type RingId } from "./radar-types";
export interface ChangeEvent {
  id: number;
  item_id: string;
  created_at: string;
  before: Partial<RadarItem> | null;
  after: Partial<RadarItem> | null;
  reason?: string | null;
  source?: string;
}
const valid = (r: unknown): r is RingId => RINGS.includes(r as RingId);
export function ringMoves(events: readonly ChangeEvent[]) {
  return events
    .filter(
      (e) => valid(e.before?.ring) && valid(e.after?.ring) && e.before!.ring !== e.after!.ring,
    )
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
}
export function aggregateTrends(
  items: readonly RadarItem[],
  events: readonly ChangeEvent[],
  now = new Date(),
) {
  const ordered = [...events]
    .filter((e) => Date.parse(e.created_at) <= now.getTime())
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
  const moves = ringMoves(ordered);
  const counts = new Map<string, number>();
  const flows = new Map<string, number>();
  for (const e of moves) {
    counts.set(e.item_id, (counts.get(e.item_id) ?? 0) + 1);
    const key = `${e.before!.ring}:${e.after!.ring}`;
    flows.set(key, (flows.get(key) ?? 0) + 1);
  }
  // Undo every event after each month end, including creates, deletes and restores.
  const state = new Map(items.map((i) => [i.id, i.ring]));
  let cursor = 0;
  const start = ordered.length
    ? ordered[ordered.length - 1]!.created_at.slice(0, 7)
    : now.toISOString().slice(0, 7);
  const dates: Date[] = [];
  for (
    let d = new Date(`${start}-01T00:00:00Z`);
    d <= now;
    d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))
  )
    dates.push(d);
  const monthly = dates
    .reverse()
    .map((d) => {
      const end = Math.min(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1), now.getTime() + 1);
      while (cursor < ordered.length && Date.parse(ordered[cursor]!.created_at) >= end) {
        const e = ordered[cursor++]!;
        if (valid(e.before?.ring)) state.set(e.item_id, e.before!.ring!);
        else state.delete(e.item_id);
      }
      const row = { month: d.toISOString().slice(0, 7), adopt: 0, trial: 0, assess: 0, hold: 0 };
      for (const r of state.values()) row[r]++;
      return row;
    })
    .reverse();
  const quadrants = [...new Set(items.map((i) => i.quadrant))].map((quadrant) => {
    const group = items.filter((i) => i.quadrant === quadrant);
    return {
      quadrant,
      total: group.length,
      healthy: group.filter((i) => i.ring === "adopt" || i.ring === "trial").length / group.length,
      hold: group.filter((i) => i.ring === "hold").length / group.length,
    };
  });
  return {
    moves,
    monthly,
    quadrants,
    mostMoved: [...counts]
      .map(([id, count]) => ({ id, count }))
      .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)),
    flows: [...flows].map(([key, count]) => {
      const [from, to] = key.split(":");
      return { from: from as RingId, to: to as RingId, count };
    }),
  };
}
export function technologyHistory(itemId: string, events: readonly ChangeEvent[]) {
  const moves = ringMoves(events).filter((e) => e.item_id === itemId);
  if (!moves.length) return [];
  return [
    {
      date: moves[0]!.created_at,
      ring: moves[0]!.before!.ring!,
      rank: RINGS.indexOf(moves[0]!.before!.ring!),
    },
    ...moves.map((e) => ({
      date: e.created_at,
      ring: e.after!.ring!,
      rank: RINGS.indexOf(e.after!.ring!),
    })),
  ];
}
export function ringMovesCsv(events: readonly ChangeEvent[]) {
  const cell = safeCsvCell;
  return [
    ["item_id", "date", "from", "to", "reason", "source"],
    ...ringMoves(events).map((e) => [
      e.item_id,
      e.created_at,
      e.before!.ring,
      e.after!.ring,
      e.reason,
      e.source,
    ]),
  ]
    .map((row) => row.map(cell).join(","))
    .join("\r\n");
}
