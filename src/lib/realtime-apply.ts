import type { RadarItem } from "./radar-types";

/** Row shape carried by a postgres_changes payload for radar_items(_public). */
export interface ItemRow {
  id?: string;
  data?: RadarItem;
  sort?: number;
  updated_at?: string;
  revision?: number;
}

export type ItemEvent =
  { type: "INSERT" | "UPDATE"; row: ItemRow } | { type: "DELETE"; id: string };

export interface ItemMeta {
  sort: number;
  updatedAt: string;
}

/** Stored rows may predate a field (e.g. no `tags`); give list fields safe defaults so one old row
 *  cannot crash every page that lists technologies. */
export function withItemDefaults(data: RadarItem): RadarItem {
  if (Array.isArray(data.tags) && Array.isArray(data.history)) return data;
  return {
    ...data,
    tags: Array.isArray(data.tags) ? data.tags : [],
    history: Array.isArray(data.history) ? data.history : [],
  };
}

/** Converts a raw realtime payload into an ItemEvent, or null when the payload
 *  is incomplete (missing row data or delete id) and a full refetch is needed. */
export function toItemEvent(payload: {
  eventType?: string;
  new?: Record<string, unknown>;
  old?: Record<string, unknown>;
}): ItemEvent | null {
  const t = payload.eventType;
  if (t === "INSERT" || t === "UPDATE") {
    const row = payload.new as ItemRow | undefined;
    if (!row?.id || !row.data || typeof row.data !== "object") return null;
    return { type: t, row };
  }
  if (t === "DELETE") {
    const id = (payload.old as { id?: string } | undefined)?.id;
    return id ? { type: "DELETE", id } : null;
  }
  return null;
}

/** Applies one item event to the current list, keeping the (sort, updated_at)
 *  ordering. Returns null when the event cannot be applied and the caller must
 *  fall back to a full refetch. */
export function applyItemEvent(
  items: RadarItem[],
  meta: Map<string, ItemMeta>,
  revs: Map<string, number>,
  ev: ItemEvent,
): RadarItem[] | null {
  if (ev.type === "DELETE") {
    if (!ev.id) return null;
    meta.delete(ev.id);
    revs.delete(ev.id);
    return items.filter((i) => i.id !== ev.id);
  }
  const row = ev.row;
  if (!row.id || !row.data) return null;
  meta.set(row.id, { sort: row.sort ?? 0, updatedAt: row.updated_at ?? "" });
  if (typeof row.revision === "number") revs.set(row.id, row.revision);
  const next = items.some((i) => i.id === row.id)
    ? items.map((i) => (i.id === row.id ? withItemDefaults(row.data!) : i))
    : [...items, withItemDefaults(row.data)];
  return next.sort((a, b) => {
    const ma = meta.get(a.id) ?? { sort: 0, updatedAt: "" };
    const mb = meta.get(b.id) ?? { sort: 0, updatedAt: "" };
    return ma.sort - mb.sort || ma.updatedAt.localeCompare(mb.updatedAt);
  });
}

/** Detects bulk operations: more than `limit` events within `windowMs` means a
 *  bulk import/restore is in flight and a single debounced refetch is cheaper
 *  than applying hundreds of payloads one by one. */
export class BulkDetector {
  private times: number[] = [];
  constructor(
    private readonly limit = 20,
    private readonly windowMs = 500,
    private readonly now: () => number = Date.now,
  ) {}
  /** Records one event; returns true when the burst exceeds the limit. */
  record(): boolean {
    const t = this.now();
    this.times = this.times.filter((x) => t - x < this.windowMs);
    this.times.push(t);
    return this.times.length > this.limit;
  }
}
