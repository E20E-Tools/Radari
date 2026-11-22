import type { ChangeStatus, HistoryEntry, RadarItem } from "./radar-types";

/** An item stops counting as New this many days after it first appeared on the radar. */
export const NEW_STATUS_DAYS = 90;
const DAY_MS = 86_400_000;

export interface StatusDates {
  /** Earliest recorded appearance (change log / creation record); history dates are added on top. */
  firstSeenAt?: string | null | undefined;
  /** Most recent completed review. Any completed review clears New immediately. */
  lastReviewedAt?: string | null | undefined;
}
export type StatusDateMap = ReadonlyMap<string, StatusDates>;

/** Parses YYYY-MM-DD (or longer ISO) and month-only YYYY-MM history dates (first of the month). */
function parseDate(v: string | null | undefined): number | null {
  if (!v) return null;
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(v.trim());
  const t = m ? Date.UTC(+m[1]!, +m[2]! - 1, m[3] ? +m[3] : 1) : Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

/** Earliest known appearance: the change-log date or the earliest timeline entry, whichever is older. */
export function firstSeen(
  history: readonly Pick<HistoryEntry, "date">[] | undefined,
  firstSeenAt?: string | null,
): number | null {
  const all = [firstSeenAt, ...(history ?? []).map((h) => h.date)]
    .map(parseDate)
    .filter((t): t is number => t !== null);
  return all.length ? Math.min(...all) : null;
}

/**
 * The one rule for the displayed change status. Only "new" is affected: it becomes "no-change"
 * once NEW_STATUS_DAYS have passed since first appearance, or as soon as a review is completed.
 * Unknown dates never expire New. Stored item data is never rewritten.
 */
const KNOWN = ["new", "moved-in", "moved-out", "no-change"] as const;

export function effectiveStatus(
  item: { status?: ChangeStatus | undefined; history?: readonly Pick<HistoryEntry, "date">[] },
  { firstSeenAt, lastReviewedAt, now }: StatusDates & { now: number },
): ChangeStatus {
  // Unknown values (e.g. an imported "unchanged") display as "no-change" instead of a raw key.
  const status: ChangeStatus = (KNOWN as readonly string[]).includes(item.status ?? "")
    ? (item.status as ChangeStatus)
    : "no-change";
  if (status !== "new") return status;
  if (parseDate(lastReviewedAt) !== null) return "no-change";
  const seen = firstSeen(item.history, firstSeenAt);
  if (seen === null) return "new";
  return Math.floor((now - seen) / DAY_MS) >= NEW_STATUS_DAYS ? "no-change" : "new";
}

/** Rows from the public `radar_item_status_dates()` function. */
export function toStatusDateMap(
  rows:
    | readonly {
        item_id: string;
        first_seen_at: string | null;
        last_reviewed_at: string | null;
      }[]
    | null
    | undefined,
): StatusDateMap {
  return new Map(
    (rows ?? []).map((r) => [
      r.item_id,
      { firstSeenAt: r.first_seen_at, lastReviewedAt: r.last_reviewed_at },
    ]),
  );
}

/** Applies the displayed status to a list; unchanged items keep their identity. */
export function withEffectiveStatus<T extends Pick<RadarItem, "id" | "status" | "history">>(
  items: readonly T[],
  dates: StatusDateMap,
  now: number = Date.now(),
): T[] {
  return items.map((i) => {
    const status = effectiveStatus(i, { ...dates.get(i.id), now });
    return status === i.status ? i : { ...i, status };
  });
}

/**
 * Before a write, put back the stored status when the editor left the displayed one untouched,
 * so saving an item never turns an expired "new" into stored "no-change".
 */
export function keepStoredStatus<T extends Pick<RadarItem, "id" | "status">>(
  next: T,
  stored: Pick<RadarItem, "id" | "status"> | undefined,
  shown: Pick<RadarItem, "id" | "status"> | undefined,
): T {
  if (!stored || !shown || stored.status === shown.status || next.status !== shown.status)
    return next;
  return { ...next, status: stored.status };
}

/** Public JSON/CSV/API records: replaces the status field with the displayed one. */
export function publicRecordStatus(
  d: Record<string, unknown>,
  dates: StatusDateMap,
  now: number = Date.now(),
): Record<string, unknown> {
  const id = typeof d["id"] === "string" ? d["id"] : "";
  const history = Array.isArray(d["history"])
    ? (d["history"] as unknown[]).filter(
        (h): h is { date: string } =>
          !!h && typeof h === "object" && typeof (h as { date?: unknown }).date === "string",
      )
    : [];
  const status = d["status"] as ChangeStatus | undefined;
  if (status !== "new") return d;
  return { ...d, status: effectiveStatus({ status, history }, { ...dates.get(id), now }) };
}
