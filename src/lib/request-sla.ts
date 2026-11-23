import type { TechnologyRequest } from "./technology-requests";
import { COMMITTEE_PREFIX } from "./requests";

/**
 * Request response-time targets in Saudi working days (Sunday–Thursday minus listed public
 * holidays, Asia/Riyadh, UTC+3 all year) and the requester-facing stage tracker.
 * Display only: the database decides who may act.
 */
export interface PublicHoliday {
  /** YYYY-MM-DD, Riyadh calendar day. */
  day: string;
  name: string;
}
export interface SlaTargets {
  submitted: number;
  inReview: number;
  committee: number;
  dueSoon: number;
  /** Official holidays kept by admins; absent or empty means weekends only. */
  holidays?: PublicHoliday[];
}
/** The four numeric targets (everything in SlaTargets except the holiday list). */
export type SlaKey = "submitted" | "inReview" | "committee" | "dueSoon";
export const DEFAULT_SLA: SlaTargets = { submitted: 5, inReview: 10, committee: 10, dueSoon: 2 };
export const SLA_BOUNDS = {
  submitted: [1, 60],
  inReview: [1, 60],
  committee: [1, 90],
  dueSoon: [0, 10],
} as const satisfies Record<SlaKey, readonly [number, number]>;

export function validSla(t: SlaTargets): boolean {
  return (Object.keys(SLA_BOUNDS) as SlaKey[]).every((k) => {
    const v = t[k];
    const [lo, hi] = SLA_BOUNDS[k];
    return Number.isInteger(v) && v >= lo && v <= hi;
  });
}
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Keeps well-formed entries only, sorted by day, one per day. */
export function parseHolidays(raw: unknown): PublicHoliday[] {
  if (!Array.isArray(raw)) return [];
  const byDay = new Map<string, PublicHoliday>();
  for (const h of raw) {
    if (!h || typeof h !== "object") continue;
    const day = (h as Record<string, unknown>)["day"];
    const name = (h as Record<string, unknown>)["name"];
    if (
      typeof day !== "string" ||
      !ISO_DAY.test(day) ||
      Number.isNaN(Date.parse(`${day}T00:00:00Z`))
    )
      continue;
    if (typeof name !== "string" || !name.trim()) continue;
    byDay.set(day, { day, name: name.trim() });
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}
export function parseSla(raw: unknown): SlaTargets | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const t = {
    submitted: Number(o["submitted"]),
    inReview: Number(o["inReview"]),
    committee: Number(o["committee"]),
    dueSoon: Number(o["dueSoon"]),
  };
  return validSla(t) ? { ...t, holidays: parseHolidays(o["holidays"]) } : null;
}

// ---------- Working-day math (Riyadh) ----------
const DAY = 86_400_000;
const RIYADH_OFFSET = 3 * 3_600_000;
/** Day number in Riyadh local time (0 = 1970-01-01, a Thursday). */
export const riyadhDay = (ms: number) => Math.floor((ms + RIYADH_OFFSET) / DAY);
/** 0 = Sunday … 6 = Saturday. */
export const weekday = (day: number) => (((day + 4) % 7) + 7) % 7;
/** Riyadh day number for a YYYY-MM-DD calendar date. */
export const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);
/** Day numbers of the listed holidays, for the working-day helpers. */
export const holidaySet = (holidays: readonly PublicHoliday[] = []): ReadonlySet<number> =>
  new Set(holidays.map((h) => dayNumber(h.day)));
const NO_HOLIDAYS: ReadonlySet<number> = new Set();
/** Friday and Saturday are the Saudi weekend; listed public holidays are off too. */
export const isWorkingDay = (day: number, holidays: ReadonlySet<number> = NO_HOLIDAYS) =>
  weekday(day) !== 5 && weekday(day) !== 6 && !holidays.has(day);
/** Last millisecond of a Riyadh day, as an instant. */
export const endOfRiyadhDay = (day: number) => (day + 1) * DAY - RIYADH_OFFSET - 1;

/** Deadline `n` working days after `start`: the end of the n-th working day following the start day. */
export function addWorkingDays(
  start: string | number | Date,
  n: number,
  holidays: ReadonlySet<number> = NO_HOLIDAYS,
): Date {
  let day = riyadhDay(new Date(start).getTime());
  let left = Math.max(0, Math.floor(n));
  if (left === 0) return new Date(endOfRiyadhDay(day));
  while (left > 0) {
    day++;
    if (isWorkingDay(day, holidays)) left--;
  }
  return new Date(endOfRiyadhDay(day));
}
/** Working days after today up to and including the due day (0 when due today or past). */
export function workingDaysLeft(
  now: number | Date,
  due: number | Date,
  holidays: ReadonlySet<number> = NO_HOLIDAYS,
): number {
  const today = riyadhDay(new Date(now).getTime());
  const end = riyadhDay(new Date(due).getTime());
  let n = 0;
  for (let d = today + 1; d <= end; d++) if (isWorkingDay(d, holidays)) n++;
  return n;
}

export type SlaChip = "on_track" | "due_soon" | "overdue";
export function slaChip(
  due: Date | number,
  now: Date | number = Date.now(),
  dueSoon = DEFAULT_SLA.dueSoon,
  holidays: ReadonlySet<number> = NO_HOLIDAYS,
): SlaChip {
  if (new Date(now).getTime() > new Date(due).getTime()) return "overdue";
  return workingDaysLeft(now, due, holidays) <= dueSoon ? "due_soon" : "on_track";
}
export const SLA_CHIP_LABEL: Record<SlaChip, string> = {
  on_track: "On track",
  due_soon: "Due soon",
  overdue: "Overdue",
};

// ---------- Stage tracker ----------
export type TrackStage =
  | "submitted"
  | "in_review"
  | "committee"
  | "changes_requested"
  | "approved"
  | "rejected"
  | "applied"
  | "withdrawn";
export type StepId = "submitted" | "in_review" | "committee" | "decided" | "applied";
export type Outcome = "approved" | "rejected" | "changes_requested";
export interface TrackStep {
  id: StepId;
  state: "done" | "current" | "upcoming";
  date: string | null;
  outcome?: Outcome;
}
export type TrackedRequest = Pick<
  TechnologyRequest,
  | "status"
  | "created_at"
  | "updated_at"
  | "conversation"
  | "published_at"
  | "decided_at"
  | "committee_outcome"
> & {
  review_started_at?: string | null;
  sla_stage?: string | null;
  sla_entered_at?: string | null;
  sla_due_at?: string | null;
  sla_decision_due_at?: string | null;
};

const conv = (r: TrackedRequest) => r.conversation ?? [];
const handOffEntry = (r: TrackedRequest) =>
  conv(r).find((c) => c.message?.startsWith(COMMITTEE_PREFIX)) ?? null;

/** Mirrors `request_track_stage` in the database. */
export function trackStage(r: TrackedRequest): TrackStage {
  if (r.status === "withdrawn") return "withdrawn";
  if (r.status === "approved") return r.published_at ? "applied" : "approved";
  if (r.status === "rejected") return "rejected";
  if (r.status === "needs_info") return "changes_requested";
  if (r.committee_outcome === "pending" || r.committee_outcome === "deferred") return "committee";
  const lastAdmin = [...conv(r)]
    .reverse()
    .find((c) => c.author === "admin" || c.message?.startsWith(COMMITTEE_PREFIX));
  if (lastAdmin?.message?.startsWith(COMMITTEE_PREFIX)) return "committee";
  if (conv(r).some((c) => c.author === "admin") || r.review_started_at) return "in_review";
  return "submitted";
}
const earliest = (...d: (string | null | undefined)[]) =>
  d.filter((x): x is string => !!x).sort()[0] ?? null;
const latest = (...d: (string | null | undefined)[]) =>
  d
    .filter((x): x is string => !!x)
    .sort()
    .at(-1) ?? null;

/** When the request entered its current stage (the SLA clock start). */
export function stageEnteredAt(r: TrackedRequest, stage = trackStage(r)): string {
  const c = conv(r);
  const lastNeedsInfo = [...c].reverse().find((e) => e.action === "needs_info");
  switch (stage) {
    case "submitted":
      return r.created_at;
    case "in_review": {
      if (lastNeedsInfo) {
        const reply = c.find(
          (e) =>
            e.author === "requester" && e.date > lastNeedsInfo.date && e.action !== "withdrawn",
        );
        return reply?.date ?? lastNeedsInfo.date;
      }
      return (
        earliest(r.review_started_at, c.find((e) => e.author === "admin")?.date) ?? r.created_at
      );
    }
    case "committee":
      return (
        handOffEntry(r)?.date ??
        latest(r.review_started_at, c.find((e) => e.author === "admin")?.date) ??
        r.updated_at
      );
    case "changes_requested":
      return lastNeedsInfo?.date ?? r.updated_at;
    case "approved":
    case "rejected":
      return r.decided_at ?? r.updated_at;
    case "applied":
      return r.published_at ?? r.updated_at;
    case "withdrawn":
      return r.updated_at;
  }
}

export const sentToCommitteeTrack = (r: TrackedRequest) =>
  r.committee_outcome != null || !!handOffEntry(r);

/** Stepper: Submitted → In review → (Committee) → Decided → Applied to radar, with known dates. */
export function trackerSteps(r: TrackedRequest): TrackStep[] {
  const stage = trackStage(r);
  const c = conv(r);
  const committee = sentToCommitteeTrack(r);
  const reviewDate = earliest(
    r.review_started_at,
    c.find((e) => e.author === "admin" || e.message?.startsWith(COMMITTEE_PREFIX))?.date,
  );
  const committeeDate = handOffEntry(r)?.date ?? (committee ? reviewDate : null);
  const decisionEntry = [...c]
    .reverse()
    .find((e) => ["approved", "rejected", "needs_info"].includes(e.action));
  const outcome: Outcome | undefined =
    stage === "approved" || stage === "applied"
      ? "approved"
      : stage === "rejected"
        ? "rejected"
        : stage === "changes_requested"
          ? "changes_requested"
          : undefined;
  const order: StepId[] = [
    "submitted",
    "in_review",
    ...(committee ? (["committee"] as StepId[]) : []),
    "decided",
    "applied",
  ];
  const currentStep: StepId =
    stage === "submitted"
      ? "submitted"
      : stage === "in_review"
        ? "in_review"
        : stage === "committee"
          ? "committee"
          : stage === "applied"
            ? "applied"
            : stage === "withdrawn"
              ? (order.find((s) => s === "in_review" && reviewDate) ?? "submitted")
              : "decided";
  const idx = order.indexOf(currentStep);
  const dates: Record<StepId, string | null> = {
    submitted: r.created_at,
    in_review: reviewDate,
    committee: committeeDate,
    decided: outcome ? (r.decided_at ?? decisionEntry?.date ?? null) : null,
    applied: r.published_at,
  };
  return order.map((id, i) => {
    const state: TrackStep["state"] =
      i < idx || (id === "applied" && stage === "applied")
        ? "done"
        : i === idx
          ? "current"
          : "upcoming";
    return {
      id,
      state,
      date: state === "upcoming" ? null : dates[id],
      ...(id === "decided" && outcome ? { outcome } : {}),
    };
  });
}

export interface SlaState {
  stage: TrackStage;
  enteredAt: string;
  /** Deadline for the current stage (null when no target applies). */
  stageDue: Date | null;
  /** Expected decision date (null once decided or while waiting on the requester). */
  decisionDue: Date | null;
  chip: SlaChip | "waiting" | null;
}
/** SLA status for the current stage; the clock pauses while the requester owes an answer. */
export function slaState(
  r: TrackedRequest,
  sla: SlaTargets = DEFAULT_SLA,
  now: Date | number = Date.now(),
): SlaState {
  const stage = trackStage(r);
  const off = holidaySet(sla.holidays);
  let stageDue: Date | null = null;
  let decisionDue: Date | null = null;
  // Dates frozen by the database when this stage began win: later target or holiday edits must
  // not move them. Computed only when nothing was stored for the current stage.
  const frozen = r.sla_stage === stage && !!r.sla_due_at;
  const enteredAt = frozen && r.sla_entered_at ? r.sla_entered_at : stageEnteredAt(r, stage);
  if (frozen) {
    stageDue = new Date(r.sla_due_at!);
    decisionDue = new Date(r.sla_decision_due_at ?? r.sla_due_at!);
  } else if (stage === "submitted") {
    stageDue = addWorkingDays(enteredAt, sla.submitted, off);
    decisionDue = addWorkingDays(enteredAt, sla.submitted + sla.inReview, off);
  } else if (stage === "in_review") {
    stageDue = decisionDue = addWorkingDays(enteredAt, sla.inReview, off);
  } else if (stage === "committee") {
    stageDue = decisionDue = addWorkingDays(enteredAt, sla.committee, off);
  }
  const chip =
    stage === "changes_requested"
      ? "waiting"
      : stageDue
        ? slaChip(stageDue, now, sla.dueSoon, off)
        : null;
  return { stage, enteredAt, stageDue, decisionDue, chip };
}
export const isSlaOverdue = (r: TrackedRequest, sla?: SlaTargets, now?: Date | number) =>
  slaState(r, sla, now).chip === "overdue";

/** Admin attention line: open requests past their stage target, and how many crossed it this week. */
export function overdueSummary(
  rows: TrackedRequest[],
  sla: SlaTargets = DEFAULT_SLA,
  now: Date | number = Date.now(),
) {
  const t = new Date(now).getTime();
  let overdue = 0;
  let thisWeek = 0;
  for (const r of rows) {
    const s = slaState(r, sla, t);
    if (s.chip !== "overdue" || !s.stageDue) continue;
    overdue++;
    if (s.stageDue.getTime() > t - 7 * DAY) thisWeek++;
  }
  return { overdue, thisWeek };
}
