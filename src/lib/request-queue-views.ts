import { displayStatus, type DisplayStatus } from "./requests";
import type { TechnologyRequest } from "./technology-requests";

/** Board columns, in stage order; "closed" shows only when it holds something. */
export const BOARD_COLUMNS = [
  { id: "submitted", title: "Submitted", statuses: ["submitted"] },
  { id: "in_review", title: "In review", statuses: ["in_review"] },
  { id: "needs_info", title: "Needs info", statuses: ["needs_info"] },
  {
    id: "committee",
    title: "Committee",
    statuses: ["with_committee", "committee_decided", "deferred"],
  },
  { id: "ready", title: "Ready to apply", statuses: ["approved"] },
  { id: "closed", title: "Closed", statuses: ["applied", "rejected", "withdrawn"] },
] as const satisfies readonly { id: string; title: string; statuses: readonly DisplayStatus[] }[];
export type BoardColumnId = (typeof BOARD_COLUMNS)[number]["id"];

/**
 * Rows per board column, keeping the given (queue) order inside each column. With one status
 * picked (not "all" or "open"), only the column holding that status is shown, so a filter for
 * "Rejected" does not show a row of empty stage columns with its result scrolled off-screen.
 */
export function boardColumns(
  rows: TechnologyRequest[],
  status: DisplayStatus | "all" | "open" = "all",
) {
  const one = status !== "all" && status !== "open" ? status : null;
  return BOARD_COLUMNS.filter((c) => !one || (c.statuses as readonly DisplayStatus[]).includes(one))
    .map((c) => ({
      id: c.id as BoardColumnId,
      title: c.title,
      rows: rows.filter((r) => (c.statuses as readonly DisplayStatus[]).includes(displayStatus(r))),
    }))
    .filter((c) => one || c.id !== "closed" || c.rows.length > 0);
}

/** Whole days a request has waited since it was submitted (never negative). */
export function waitingDays(r: Pick<TechnologyRequest, "created_at">, now = new Date()): number {
  const t = new Date(r.created_at).getTime();
  return Number.isNaN(t) ? 0 : Math.max(0, Math.floor((now.getTime() - t) / 86_400_000));
}

/**
 * Inbox groups: requests about the same technology (name, case-insensitive) together, so a
 * reviewer sees duplicates side by side. Groups follow the queue order of their first request.
 */
export function inboxGroups(rows: TechnologyRequest[]) {
  const groups = new Map<string, { name: string; rows: TechnologyRequest[] }>();
  for (const r of rows) {
    const name = (r.payload.name ?? "").trim() || "Unnamed";
    const key = name.toLowerCase();
    const g = groups.get(key) ?? { name, rows: [] };
    g.rows.push(r);
    groups.set(key, g);
  }
  return [...groups.values()];
}
