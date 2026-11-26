/**
 * Tracked exit plans (staged schema `drizzle/migrations/0150_exit_plan_tracking.sql`): one plan per Hold
 * technology with steps, due dates, a replacement and an owner. Percent complete is derived from
 * the steps here and never stored. The older derived view (`exit-plans.ts`, team progress from
 * stewardship) is unchanged.
 */
export type PlanStatus = "active" | "completed" | "cancelled";
export interface TrackedStep {
  id: string;
  position: number;
  title: string;
  due_date: string | null;
  done_at: string | null;
}
export interface TrackedEvent {
  id: number;
  kind: string;
  reason: string;
  created_at: string;
  actor_label: string | null;
}
export interface TrackedPlan {
  id: string;
  item_id: string;
  owner_user_id: string | null;
  owner_label: string | null;
  replacement_id: string | null;
  target_date: string | null;
  status: PlanStatus;
  note: string;
  revision: number;
  can_edit: boolean;
  can_manage: boolean;
  steps: TrackedStep[];
  events: TrackedEvent[];
}

/** Share of steps done, 0–100; null when the plan has no steps yet. */
export function percentComplete(steps: readonly Pick<TrackedStep, "done_at">[]): number | null {
  if (!steps.length) return null;
  return Math.round((steps.filter((s) => s.done_at).length / steps.length) * 100);
}

export type StepState = "done" | "overdue" | "due_soon" | "open";
export const DUE_SOON_DAYS = 7;
/** Matches the reminder job: open steps due within 7 days are "due soon", earlier ones overdue. */
export function stepState(
  step: Pick<TrackedStep, "done_at" | "due_date">,
  today: string,
): StepState {
  if (step.done_at) return "done";
  const due = step.due_date?.slice(0, 10);
  if (!due) return "open";
  if (due < today) return "overdue";
  return due <= addDays(today, DUE_SOON_DAYS) ? "due_soon" : "open";
}
function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export type PlanHealth = "finished" | "cancelled" | "overdue" | "attention" | "on_track";
export function planHealth(
  plan: Pick<TrackedPlan, "status" | "steps" | "target_date">,
  today: string,
): PlanHealth {
  if (plan.status === "completed") return "finished";
  if (plan.status === "cancelled") return "cancelled";
  if (
    (plan.target_date && plan.target_date < today) ||
    plan.steps.some((s) => stepState(s, today) === "overdue")
  )
    return "overdue";
  if (!plan.steps.length || plan.steps.some((s) => stepState(s, today) === "due_soon"))
    return "attention";
  return "on_track";
}

export const EVENT_LABEL: Record<string, string> = {
  created: "Plan opened (moved to Hold)",
  reopened: "Plan reopened",
  updated: "Plan details changed",
  step_added: "Step added",
  step_updated: "Step changed",
  step_done: "Step completed",
  step_reopened: "Step reopened",
  step_removed: "Step removed",
  reminder: "Reminder sent",
};

/** Plain-language text for database refusals; unknown messages fall back to a generic line. */
export function exitPlanErrorText(message: string | undefined): string {
  const m = (message ?? "").toLowerCase();
  if (m.includes("feature_disabled")) return "Exit plans are switched off.";
  if (m.includes("not_authorized") || m.includes("permission denied"))
    return "You cannot change this exit plan.";
  if (m.includes("revision conflict"))
    return "Someone else changed this plan. Reload to see the latest version.";
  if (m.includes("reason is required")) return "Give a reason (at least 5 characters) to cancel.";
  if (m.includes("step title")) return "A step needs a title of 1 to 200 characters.";
  if (m.includes("at most 50 steps")) return "A plan can have at most 50 steps.";
  if (m.includes("invalid replacement")) return "Pick a different technology as the replacement.";
  if (m.includes("owner must be")) return "The owner must be a team member.";
  if (m.includes("not active")) return "Reopen the plan before changing its steps.";
  if (m.includes("not_on_hold")) return "Only technologies on Hold get an exit plan.";
  return "The exit plan could not be saved.";
}
