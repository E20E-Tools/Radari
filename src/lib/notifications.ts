export const NOTIFY_KINDS = [
  "ring",
  "section",
  "security",
  "status",
  "removed",
  "updated",
  "edition",
] as const;
export type NotifyKind = (typeof NOTIFY_KINDS)[number];

export interface NotificationRow {
  evaluation_items?: Array<{ id: string; name: string; reason: string }>;
  feedback_items?: import("./tech-feedback").FeedbackSummaryItem[];
  id: number;
  kind: string;
  item_id: string | null;
  /** Requester stage notices link to their request. */
  request_id?: string | null;
  title_en: string;
  delivery: "instant" | "digest" | string;
  email_status: string;
  read_at: string | null;
  created_at: string;
}
export interface Prefs {
  instant: boolean;
  digest: "off" | "daily" | "weekly";
  email_requested: boolean;
  kinds: NotifyKind[];
  muted_item_ids: string[];
  unsubscribed_all: boolean;
}
export const DEFAULT_PREFS: Prefs = {
  instant: true,
  digest: "off",
  email_requested: false,
  kinds: [...NOTIFY_KINDS],
  muted_item_ids: [],
  unsubscribed_all: false,
};

export function sanitizePrefs(raw: unknown): Prefs {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const kinds = Array.isArray(o["kinds"])
    ? (o["kinds"] as unknown[]).filter((k): k is NotifyKind =>
        NOTIFY_KINDS.includes(k as NotifyKind),
      )
    : DEFAULT_PREFS.kinds;
  const d = o["digest"];
  return {
    instant: o["instant"] !== false,
    digest: d === "daily" || d === "weekly" ? d : "off",
    email_requested: o["email_requested"] === true,
    kinds: [...new Set(kinds)],
    muted_item_ids: Array.isArray(o["muted_item_ids"])
      ? [
          ...new Set(
            (o["muted_item_ids"] as unknown[]).filter((x): x is string => typeof x === "string"),
          ),
        ].slice(0, 500)
      : [],
    unsubscribed_all: o["unsubscribed_all"] === true,
  };
}

/** No email provider is connected to this project, so email delivery is never reported as sent. */
export const EMAIL_PROVIDER_CONNECTED = false;
export function emailState(p: Prefs): "off" | "unavailable" | "on" {
  if (!p.email_requested) return "off";
  return EMAIL_PROVIDER_CONNECTED ? "on" : "unavailable";
}

export const unreadCount = (rows: NotificationRow[]) => rows.filter((r) => !r.read_at).length;

/** Digest = notifications inside the last day/week, grouped by technology (editions grouped together). */
export function buildDigest(rows: NotificationRow[], period: "daily" | "weekly", now = new Date()) {
  const since = now.getTime() - (period === "daily" ? 1 : 7) * 86400000;
  const groups = new Map<string, NotificationRow[]>();
  for (const r of rows) {
    if (new Date(r.created_at).getTime() < since) continue;
    const k = r.item_id ?? "__edition";
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups.entries()].map(([key, list]) => ({
    key,
    count: list.length,
    latest: list[0]!,
  }));
}

/** Merge an incoming realtime row without duplicating a replayed one. */
export function mergeIncoming(
  rows: NotificationRow[],
  incoming: NotificationRow,
): NotificationRow[] {
  if (rows.some((r) => r.id === incoming.id)) return rows;
  return [incoming, ...rows].slice(0, 100);
}

/** Title shown in the UI: always the stored English title (legacy Arabic titles are ignored). */
export function notificationTitle(en: string | null): string {
  return en ?? "";
}

/** Bell filter groups, in display order. */
export const NOTIFICATION_GROUPS = ["radar", "requests", "committee", "other"] as const;
export type NotificationGroup = (typeof NOTIFICATION_GROUPS)[number];
export const NOTIFICATION_GROUP_LABEL: Record<NotificationGroup, string> = {
  radar: "Radar",
  requests: "Requests",
  committee: "Committee",
  other: "Other",
};
const RADAR_KINDS = new Set<string>([...NOTIFY_KINDS, "discussion", "team_hold"]);

/** Which bell filter a notice belongs to (request link first, then its kind). */
export function notificationGroup(
  r: Pick<NotificationRow, "kind" | "request_id">,
): NotificationGroup {
  if (r.request_id || r.kind === "request_stage") return "requests";
  if (r.kind === "committee" || r.kind === "board") return "committee";
  if (RADAR_KINDS.has(r.kind) || r.kind.startsWith("evaluation") || r.kind.startsWith("feedback"))
    return "radar";
  return "other";
}

const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * Notices grouped by the viewer's local day, newest day first, keeping the given order inside a
 * day. `when` is "today", "yesterday" or the local date (YYYY-MM-DD) for the screen to format.
 */
export function groupByDay<T extends Pick<NotificationRow, "created_at">>(
  rows: T[],
  now = new Date(),
): { day: string; when: "today" | "yesterday" | "date"; rows: T[] }[] {
  const today = localDay(now);
  const yesterday = localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const d = new Date(r.created_at);
    const key = Number.isNaN(d.getTime()) ? "unknown" : localDay(d);
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return (
    [...groups.entries()]
      // Newest day first; a notice with an unreadable date goes last.
      .sort((a, b) => (a[0] === "unknown" ? 1 : b[0] === "unknown" ? -1 : b[0].localeCompare(a[0])))
      .map(([day, list]) => ({
        day,
        when: day === today ? "today" : day === yesterday ? "yesterday" : "date",
        rows: list,
      }))
  );
}
