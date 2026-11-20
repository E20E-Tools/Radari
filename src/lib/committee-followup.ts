/** Decision follow-up rules (pure): unapplied approvals, overdue actions, matters arising, circulation readiness. */
import { changesRadar, isActionOverdue, type ActionItem, type CirculationState } from "./committee";
import type { Outcome, Decision } from "./committee";

const DAY = 86_400_000;
/** Approved radar changes older than this many days count in the admin attention overview. */
export const UNAPPLIED_ATTENTION_DAYS = 7;
export const CIRCULATION_MIN_DAYS = 1;
export const CIRCULATION_MAX_DAYS = 14;

/** Whole days elapsed since an ISO timestamp (0 for the same day or invalid dates). */
export function daysSince(iso: string | null | undefined, now: Date = new Date()): number {
  const t = iso ? new Date(iso).getTime() : NaN;
  return Number.isNaN(t) ? 0 : Math.max(0, Math.floor((now.getTime() - t) / DAY));
}

export interface UnappliedSource {
  id: string;
  outcome: Outcome | null;
  decision: Decision | null;
  appliedAt: string | null;
  decidedAt: string | null;
}
/** Approved decisions that change the radar but are not applied yet, oldest first, with their age. */
export function unappliedApproved<T extends UnappliedSource>(
  rows: T[],
  now: Date = new Date(),
): (T & { ageDays: number })[] {
  return rows
    .filter((r) => r.outcome === "approved" && changesRadar(r) && !r.appliedAt)
    .map((r) => ({ ...r, ageDays: daysSince(r.decidedAt, now) }))
    .sort((a, b) => b.ageDays - a.ageDays);
}

/** Admin attention lines: approved changes unapplied for more than 7 days, and overdue follow-ups. */
export function committeeAttention(
  decisions: UnappliedSource[],
  actions: Pick<ActionItem, "status" | "dueDate">[],
  now: Date = new Date(),
): { unappliedOver7: number; overdueActions: number } {
  return {
    unappliedOver7: unappliedApproved(decisions, now).filter(
      (r) => r.ageDays > UNAPPLIED_ATTENTION_DAYS,
    ).length,
    overdueActions: actions.filter((a) => isActionOverdue(a, now)).length,
  };
}

export interface MeetingRef {
  id: string;
  title: string;
  meetsAt: string;
}
/**
 * Matters arising for a meeting: unfinished follow-ups from meetings held before it, overdue first then by
 * due date. Actions of the meeting itself are never included.
 */
export function mattersArising<A extends ActionItem & { meetingId: string }>(
  actions: A[],
  meetings: MeetingRef[],
  meetingId: string,
  now: Date = new Date(),
): (A & { meetingTitle: string; meetsAt: string; overdue: boolean })[] {
  const byId = new Map(meetings.map((m) => [m.id, m]));
  const current = byId.get(meetingId);
  if (!current) return [];
  const at = new Date(current.meetsAt).getTime();
  return actions
    .filter((a) => a.status !== "done" && a.meetingId !== meetingId)
    .flatMap((a) => {
      const m = byId.get(a.meetingId);
      if (!m || !(new Date(m.meetsAt).getTime() < at)) return [];
      return [
        { ...a, meetingTitle: m.title, meetsAt: m.meetsAt, overdue: isActionOverdue(a, now) },
      ];
    })
    .sort(
      (a, b) =>
        Number(b.overdue) - Number(a.overdue) ||
        (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"),
    );
}

export type CirculationPhase = "voting" | "ready" | "no_quorum";
/**
 * What the manager can do with an open circulation: keep waiting ("voting"), record the outcome ("ready":
 * deadline passed or every linked voting member voted, and votes cast reach quorum) or not ("no_quorum").
 */
export function circulationPhase(
  c: Pick<CirculationState, "deadline" | "allVoted" | "met">,
  now: Date = new Date(),
): CirculationPhase {
  const closed = c.allVoted || new Date(c.deadline).getTime() <= now.getTime();
  if (!closed) return "voting";
  return c.met ? "ready" : "no_quorum";
}

export const validCirculationDays = (n: number) =>
  Number.isInteger(n) && n >= CIRCULATION_MIN_DAYS && n <= CIRCULATION_MAX_DAYS;

export const RECUSAL_MIN = 3;
export const RECUSAL_MAX = 500;
export const validRecusalReason = (text: string) => {
  const t = text.trim();
  return t.length >= RECUSAL_MIN && t.length <= RECUSAL_MAX;
};
