import type { TimelineEvent } from "./requests";

export const ACTIVITY_TABS = [
  { id: "all", title: "All activity" },
  { id: "messages", title: "Messages" },
  { id: "changes", title: "Status changes" },
] as const;
export type ActivityTab = (typeof ACTIVITY_TABS)[number]["id"];

const MESSAGE_KINDS = new Set<TimelineEvent["kind"]>(["message", "reply"]);

/** Events shown under one activity tab (order kept). */
export function eventsForTab(events: TimelineEvent[], tab: ActivityTab): TimelineEvent[] {
  if (tab === "all") return events;
  return events.filter((e) => MESSAGE_KINDS.has(e.kind) === (tab === "messages"));
}

const DECISION_KINDS = new Set<TimelineEvent["kind"]>([
  "decision",
  "needs_info",
  "committee",
  "applied",
]);

/** Reviewer actions for the admin decision log, newest first. */
export function decisionLog(events: TimelineEvent[]): TimelineEvent[] {
  return events
    .filter((e) => e.who === "reviewer" && DECISION_KINDS.has(e.kind))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
}
