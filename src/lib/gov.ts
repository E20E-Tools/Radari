// Governance committee V2 (spec/SPEC-committee-v2.md): shared types, labels and pure rules.
// Every rule that decides anything (quorum, majority, recusal, permissions) lives in SQL; these
// helpers only describe, count and display what the database returned.
import { RELATION_INFO, type RelationType } from "./relations";
import { riyadhToday } from "./riyadh-date";

export type GovRole = "chair" | "member" | "secretary" | "observer";
export type ItemKind =
  "request" | "ring_move" | "new_technology" | "retire" | "policy" | "exception" | "other";
export type ItemStatus =
  "submitted" | "in_review" | "scheduled" | "in_circulation" | "decided" | "withdrawn";
export type Outcome =
  "approved" | "approved_with_conditions" | "rejected" | "changes_requested" | "deferred";
export type MeetingStage = "planned" | "prepared" | "in_session" | "minutes" | "closed";
export type Channel = "meeting" | "circulation" | "fast_track";
export type Risk = "low" | "medium" | "high";
export type ActionStatus = "open" | "in_progress" | "done" | "cancelled";
export type ImpactStatus = "achieved" | "partly" | "not_achieved";
export type TargetMetric =
  | "decision_lead_time"
  | "decisions_on_time"
  | "execution_rate"
  | "actions_on_time"
  | "impact_achieved"
  | "manual";
export type Ring = "adopt" | "trial" | "assess" | "hold";

export interface Requirement {
  key: string;
  label: string;
  done: boolean;
  by?: string;
  at?: string;
}

export interface GovSettings {
  quorum_mode: "auto" | "fixed";
  quorum_fixed: number;
  majority_rule: "simple" | "two_thirds" | "unanimous";
  decision_sla_days: number;
  circulation_days: number;
  requirements: { key: string; label: string }[];
  notices_released: boolean;
}

export interface GovMember {
  id: string;
  user_id: string | null;
  name: string;
  title: string;
  role: GovRole;
  is_manager: boolean;
  term_start: string | null;
  term_end: string | null;
  active: boolean;
}

export interface GovItem {
  id: string;
  ref: number;
  kind: ItemKind;
  title: string;
  summary: string;
  technology_id: string | null;
  proposed_ring: Ring | null;
  request_id: string | null;
  requested_by: string | null;
  presenter_member: string | null;
  risk: Risk;
  fast_track: boolean;
  status: ItemStatus;
  requirements: Requirement[];
  meeting_id: string | null;
  agenda_order: number;
  ai_summary: string;
  submitted_at: string;
  due_at: string;
  decided_at: string | null;
}

export interface GovMeeting {
  id: string;
  title: string;
  scheduled_at: string;
  location: string;
  stage: MeetingStage;
  quorum_required: number | null;
  opened_at: string | null;
  closed_at: string | null;
}

export interface GovDecision {
  id: string;
  item_id: string;
  meeting_id: string | null;
  channel: Channel;
  outcome: Outcome;
  context: string;
  options: string;
  decision: string;
  consequences: string;
  conditions: string;
  condition_expires: string | null;
  review_on: string | null;
  impact_status: ImpactStatus | null;
  impact_note: string;
  votes_for: number;
  votes_against: number;
  votes_abstain: number;
  quorum_required: number | null;
  is_public: boolean;
  applied_at: string | null;
  decided_at: string;
}

export interface GovAction {
  id: string;
  decision_id: string | null;
  item_id: string | null;
  title: string;
  owner_member: string | null;
  owner_user: string | null;
  due_on: string | null;
  status: ActionStatus;
  progress: number;
  done_at: string | null;
  created_at: string;
}

export interface GovException {
  id: string;
  technology_id: string | null;
  title: string;
  standard: string;
  rationale: string;
  decision_id: string | null;
  granted_on: string;
  expires_on: string;
  status: "active" | "revoked";
}

export interface GovTarget {
  id: string;
  period: string;
  title: string;
  metric: TargetMetric;
  target: number;
  manual_value: number | null;
  owner_member: string | null;
}

export interface Tally {
  voters: number;
  quorum: number | null;
  for: number;
  against: number;
  abstain: number;
  quorum_met: boolean;
  passed: boolean;
  rule: GovSettings["majority_rule"];
}

export interface GovAccess {
  allowed: boolean;
  manager: boolean;
  canRun: boolean;
  admin: boolean;
  memberId: string | null;
  role: GovRole | null;
}

// ---------- labels ----------
export const ITEM_KIND_LABEL: Record<ItemKind, string> = {
  request: "Technology request",
  ring_move: "Ring change",
  new_technology: "New technology",
  retire: "Retire a technology",
  policy: "Policy or standard",
  exception: "Exception to a standard",
  other: "Other",
};

export const GOV_STATUS_LABEL: Record<string, string> = {
  submitted: "Submitted",
  in_review: "In review",
  scheduled: "On a meeting agenda",
  in_circulation: "Voting by circulation",
  decided: "Decided",
  withdrawn: "Withdrawn",
};

export const OUTCOME_LABEL: Record<string, string> = {
  approved: "Approved",
  approved_with_conditions: "Approved with conditions",
  rejected: "Rejected",
  changes_requested: "Changes requested",
  deferred: "Deferred",
};

export const OUTCOME_TONE: Record<Outcome, "good" | "warn" | "bad" | "neutral"> = {
  approved: "good",
  approved_with_conditions: "warn",
  rejected: "bad",
  changes_requested: "neutral",
  deferred: "neutral",
};

export const ROLE_LABEL: Record<GovRole, string> = {
  chair: "Chair",
  member: "Voting member",
  secretary: "Secretary",
  observer: "Observer",
};

export const CHANNEL_LABEL: Record<Channel, string> = {
  meeting: "Meeting",
  circulation: "Circulation",
  fast_track: "Fast track",
};

export const RISK_LABEL: Record<Risk, string> = { low: "Low", medium: "Medium", high: "High" };

export const ACTION_STATUS_LABEL: Record<ActionStatus, string> = {
  open: "Not started",
  in_progress: "In progress",
  done: "Done",
  cancelled: "Cancelled",
};

export const IMPACT_LABEL: Record<ImpactStatus, string> = {
  achieved: "Achieved",
  partly: "Partly achieved",
  not_achieved: "Not achieved",
};

export const MAJORITY_LABEL: Record<GovSettings["majority_rule"], string> = {
  simple: "Simple majority (more for than against)",
  two_thirds: "Two thirds of votes cast",
  unanimous: "Unanimous (no votes against)",
};

/** Target measures: how each is read and which direction is better. */
export const METRIC_INFO: Record<
  TargetMetric,
  { label: string; unit: string; better: "higher" | "lower"; hint: string }
> = {
  decision_lead_time: {
    label: "Average days to decide",
    unit: "days",
    better: "lower",
    hint: "From submission to the committee's final decision.",
  },
  decisions_on_time: {
    label: "Decisions within the deadline",
    unit: "%",
    better: "higher",
    hint: "Final decisions made before the item's due date.",
  },
  execution_rate: {
    label: "Follow-up actions completed",
    unit: "%",
    better: "higher",
    hint: "Actions done out of all actions open in the period.",
  },
  actions_on_time: {
    label: "Actions completed on time",
    unit: "%",
    better: "higher",
    hint: "Completed actions finished by their due date.",
  },
  impact_achieved: {
    label: "Decisions that achieved their aim",
    unit: "%",
    better: "higher",
    hint: "Impact reviews marked achieved, out of all reviews in the period.",
  },
  manual: {
    label: "Manual measure",
    unit: "",
    better: "higher",
    hint: "A value the committee records by hand.",
  },
};

// ---------- pipeline and meetings ----------
export const PIPELINE_COLUMNS: { status: ItemStatus; label: string; hint: string }[] = [
  { status: "submitted", label: "Submitted", hint: "New items waiting to be reviewed." },
  { status: "in_review", label: "In review", hint: "Preparing: complete the requirements." },
  { status: "scheduled", label: "On an agenda", hint: "Ready and booked for a meeting." },
  { status: "in_circulation", label: "In circulation", hint: "Members are voting remotely." },
  { status: "decided", label: "Decided", hint: "Final decisions, newest first." },
];

export interface MeetingStep {
  stage: MeetingStage;
  label: string;
  hint: string;
  /** Button that moves the meeting to the next step, if any. */
  next: { to: MeetingStage; label: string } | null;
}

export const MEETING_STEPS: MeetingStep[] = [
  {
    stage: "planned",
    label: "Plan",
    hint: "Set the date and add ready items to the agenda.",
    next: { to: "prepared", label: "Agenda is ready" },
  },
  {
    stage: "prepared",
    label: "Prepare",
    hint: "Order the agenda and mark who is attending.",
    next: { to: "in_session", label: "Open the session" },
  },
  {
    stage: "in_session",
    label: "Session",
    hint: "Record votes and the decision for each item.",
    next: { to: "minutes", label: "End the session" },
  },
  {
    stage: "minutes",
    label: "Minutes",
    hint: "Write the minutes; the chair approves them.",
    next: { to: "closed", label: "Close the meeting" },
  },
  { stage: "closed", label: "Closed", hint: "The record is final and locked.", next: null },
];

export const stepIndex = (stage: MeetingStage) => MEETING_STEPS.findIndex((s) => s.stage === stage);

export function requirementsProgress(reqs: Requirement[] | null | undefined) {
  const list = reqs ?? [];
  const done = list.filter((r) => r.done).length;
  return {
    done,
    total: list.length,
    pct: list.length ? Math.round((done / list.length) * 100) : 100,
    complete: done === list.length,
  };
}

const DAY = 86_400_000;

/** Days until the due date (negative when late), whole days. */
export const daysUntil = (iso: string, now: Date = new Date()) =>
  Math.ceil((new Date(iso).getTime() - now.getTime()) / DAY);

export function dueState(
  item: Pick<GovItem, "due_at" | "status">,
  now: Date = new Date(),
): "late" | "soon" | "ok" | "closed" {
  if (item.status === "decided" || item.status === "withdrawn") return "closed";
  const d = daysUntil(item.due_at, now);
  return d < 0 ? "late" : d <= 3 ? "soon" : "ok";
}

export const isOpenItem = (i: Pick<GovItem, "status">) =>
  i.status !== "decided" && i.status !== "withdrawn";

/** The latest decision per item (several rounds are possible: deferred, then decided). */
export function latestDecisionByItem(decisions: GovDecision[]): Map<string, GovDecision> {
  const out = new Map<string, GovDecision>();
  for (const d of decisions) {
    const cur = out.get(d.item_id);
    if (!cur || cur.decided_at < d.decided_at) out.set(d.item_id, d);
  }
  return out;
}

/** Plain-language vote line: "3 for · 1 against · 0 abstain — quorum 3 of 5 voters met". */
export function tallyText(t: Tally): string {
  const votes = `${t.for} for · ${t.against} against · ${t.abstain} abstain`;
  if (t.quorum == null) return `${votes} — no eligible voters`;
  const cast = t.for + t.against + t.abstain;
  return `${votes} — ${cast} of ${t.quorum} needed for quorum (${t.voters} eligible)${
    t.quorum_met ? (t.passed ? ", passes" : ", does not pass") : ""
  }`;
}

/** Outcomes the votes allow (the database enforces the same rule). */
export function allowedOutcomes(t: Tally | null): Outcome[] {
  const always: Outcome[] = ["deferred", "changes_requested"];
  if (!t || !t.quorum_met) return always;
  return t.passed ? ["approved", "approved_with_conditions", ...always] : ["rejected", ...always];
}

// ---------- execution ----------
export function actionState(
  a: Pick<GovAction, "status" | "due_on">,
  today: string = riyadhToday(),
): "done" | "cancelled" | "late" | "due_soon" | "on_track" {
  if (a.status === "done") return "done";
  if (a.status === "cancelled") return "cancelled";
  if (a.due_on && a.due_on < today) return "late";
  if (a.due_on && daysUntil(a.due_on, new Date(today)) <= 7) return "due_soon";
  return "on_track";
}

/** Execution % of one decision: average progress of its live actions (null when it has none). */
export function decisionProgress(actions: Pick<GovAction, "status" | "progress">[]): number | null {
  const live = actions.filter((a) => a.status !== "cancelled");
  if (!live.length) return null;
  return Math.round(
    live.reduce((s, a) => s + (a.status === "done" ? 100 : a.progress), 0) / live.length,
  );
}

// ---------- metrics and targets ----------
export interface GovMetrics {
  waiting: number;
  past_due: number;
  by_status: Record<string, number>;
  decisions: number;
  outcomes: Record<string, number>;
  channels: Record<string, number>;
  avg_lead_days: number | null;
  decided_on_time: number;
  actions_total: number;
  actions_done: number;
  actions_done_on_time: number;
  actions_overdue: number;
  impact_reviewed: number;
  impact_achieved: number;
  reviews_due: number;
  conditions_expiring: number;
  exceptions_active: number;
  exceptions_expiring: number;
  not_applied: number;
  by_month: { month: string; decisions: number }[];
  meetings: number;
  members: {
    id: string;
    name: string;
    role: GovRole;
    title: string;
    is_manager: boolean;
    active: boolean;
    term_start: string | null;
    term_end: string | null;
    user_id: string | null;
    meetings: number;
    present: number;
    votes: number;
    open_actions: number;
    overdue_actions: number;
  }[];
}

const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const rec = (v: unknown) =>
  v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).map(([k, n]) => [k, num(n)]))
    : {};

/** Defensive read of gov_metrics: missing or malformed fields become zero / empty. */
export function parseMetrics(raw: unknown): GovMetrics {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<
    Record<keyof GovMetrics, unknown>
  >;
  const lead = r.avg_lead_days;
  return {
    waiting: num(r.waiting),
    past_due: num(r.past_due),
    by_status: rec(r.by_status),
    decisions: num(r.decisions),
    outcomes: rec(r.outcomes),
    channels: rec(r.channels),
    avg_lead_days: lead == null ? null : num(Number(lead), 0),
    decided_on_time: num(r.decided_on_time),
    actions_total: num(r.actions_total),
    actions_done: num(r.actions_done),
    actions_done_on_time: num(r.actions_done_on_time),
    actions_overdue: num(r.actions_overdue),
    impact_reviewed: num(r.impact_reviewed),
    impact_achieved: num(r.impact_achieved),
    reviews_due: num(r.reviews_due),
    conditions_expiring: num(r.conditions_expiring),
    exceptions_active: num(r.exceptions_active),
    exceptions_expiring: num(r.exceptions_expiring),
    not_applied: num(r.not_applied),
    by_month: Array.isArray(r.by_month)
      ? (r.by_month as { month?: unknown; decisions?: unknown }[]).map((m) => ({
          month: String(m.month ?? ""),
          decisions: num(m.decisions),
        }))
      : [],
    meetings: num(r.meetings),
    members: Array.isArray(r.members) ? (r.members as GovMetrics["members"]) : [],
  };
}

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null);

/** Current value of a target measure from the period's metrics (null = no data yet). */
export function metricValue(m: GovMetrics, metric: TargetMetric, manual: number | null = null) {
  switch (metric) {
    case "decision_lead_time":
      return m.avg_lead_days;
    case "decisions_on_time":
      return pct(m.decided_on_time, m.decisions);
    case "execution_rate":
      return pct(m.actions_done, m.actions_total);
    case "actions_on_time":
      return pct(m.actions_done_on_time, m.actions_done);
    case "impact_achieved":
      return pct(m.impact_achieved, m.impact_reviewed);
    case "manual":
      return manual;
  }
}

/** How far a target is reached: 100 = met. Lower-is-better measures invert the ratio. */
export function targetProgress(
  metric: TargetMetric,
  target: number,
  value: number | null,
): { pct: number | null; state: "met" | "close" | "behind" | "no_data" } {
  if (value == null) return { pct: null, state: "no_data" };
  const lower = METRIC_INFO[metric].better === "lower";
  const ratio = lower ? (value <= 0 ? 1 : target / value) : target <= 0 ? 1 : value / target;
  const p = Math.max(0, Math.min(100, Math.round(ratio * 100)));
  return { pct: p, state: p >= 100 ? "met" : p >= 80 ? "close" : "behind" };
}

/** "2026-Q4" for a date. */
export const quarterOf = (d: Date = new Date()) =>
  `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`;

/** UTC start (inclusive) and end (exclusive) of a "YYYY-Qn" period. */
export function quarterRange(period: string): { from: string; to: string } {
  const m = /^(\d{4})-Q([1-4])$/.exec(period);
  if (!m) throw new Error("invalid_period");
  const y = Number(m[1]);
  const q = Number(m[2]);
  return {
    from: new Date(Date.UTC(y, (q - 1) * 3, 1)).toISOString(),
    to: new Date(Date.UTC(q === 4 ? y + 1 : y, q === 4 ? 0 : q * 3, 1)).toISOString(),
  };
}

/** The last n quarters ending with the given one, newest first. */
export function recentQuarters(n: number, d: Date = new Date()): string[] {
  const out: string[] = [];
  let y = d.getUTCFullYear();
  let q = Math.floor(d.getUTCMonth() / 3) + 1;
  for (let i = 0; i < n; i++) {
    out.push(`${y}-Q${q}`);
    q -= 1;
    if (q === 0) {
      q = 4;
      y -= 1;
    }
  }
  return out;
}

// ---------- impact analysis ----------
export interface RelationEdge {
  from: string;
  to: string;
  type: RelationType;
}

export interface Dependent {
  id: string;
  /** 1 = relies on the technology directly; 2+ = through another technology. */
  depth: number;
  via: RelationType;
}

/**
 * Technologies that rely on `id` through chain relations (depends on, built on, part of), directly
 * or through others: what is affected if `id` moves to Hold or is retired. Breadth-first, each
 * technology listed once at its shortest depth; capped so a large map stays readable.
 */
export function dependentsOf(id: string, edges: RelationEdge[], max = 50): Dependent[] {
  const incoming = new Map<string, RelationEdge[]>();
  for (const e of edges) {
    if (!RELATION_INFO[e.type]?.chain) continue;
    const list = incoming.get(e.to) ?? [];
    list.push(e);
    incoming.set(e.to, list);
  }
  const seen = new Set([id]);
  const out: Dependent[] = [];
  let frontier = [id];
  for (let depth = 1; frontier.length && out.length < max; depth++) {
    const next: string[] = [];
    for (const t of frontier)
      for (const e of incoming.get(t) ?? []) {
        if (seen.has(e.from)) continue;
        seen.add(e.from);
        out.push({ id: e.from, depth, via: e.type });
        next.push(e.from);
        if (out.length >= max) return out;
      }
    frontier = next;
  }
  return out;
}

/** Ring changes that call for an impact check before the committee decides. */
export const needsImpactCheck = (i: Pick<GovItem, "kind" | "proposed_ring" | "technology_id">) =>
  !!i.technology_id && (i.kind === "retire" || i.proposed_ring === "hold");

// ---------- errors ----------
/** Database messages are already plain English; strip transport noise and keep them short. */
export function govErrorText(message: string | undefined | null): string {
  const m = (message ?? "").replace(/^.*?ERROR:\s*/i, "").trim();
  if (!m) return "Something went wrong. Please try again.";
  if (/permission|42501|not[ _]authorized/i.test(m) && !/committee/i.test(m))
    return "You do not have permission for this committee action.";
  return m.length > 300 ? `${m.slice(0, 297)}…` : m;
}

/** Plain-text vote results for the minutes: one line per agenda item that has votes. */
export function voteResultsText(
  agenda: readonly Pick<GovItem, "id" | "ref" | "title">[],
  tallies: Readonly<Record<string, Tally>>,
): string {
  const lines = agenda.flatMap((i) => {
    const t = tallies[i.id];
    if (!t || t.for + t.against + t.abstain === 0) return [];
    const result = !t.quorum_met ? "no quorum" : t.passed ? "passed" : "not passed";
    return [
      `- GOV-${i.ref} ${i.title}: ${t.for} for, ${t.against} against, ${t.abstain} abstained — ${result}.`,
    ];
  });
  return lines.length ? `Vote results\n${lines.join("\n")}` : "";
}

/**
 * Committee writes an ordinary member may make: vote, declare a recusal, update an action they own.
 * Every other `govMutate` op is a manager, chair or secretary action and also needs the
 * `committee.manage` service (an explicit "No access" grant blocks it). Mirrors the database:
 * these ops call `gov_require('read')` without a chair/manager check (see `gov-op-service.test.ts`).
 */
export const GOV_MEMBER_OPS: readonly string[] = ["vote_cast", "recusal_set", "action_progress"];

/** Service key a committee write needs on top of `committee.view` (checked by the feature guard). */
export function govOpService(op: string): "committee.view" | "committee.manage" {
  return GOV_MEMBER_OPS.includes(op) ? "committee.view" : "committee.manage";
}
