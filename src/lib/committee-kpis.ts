/**
 * Committee KPIs (pure): computed from rows the caller can already read (RLS decides), never stored.
 * Days are calendar days (fractional, rounded to one decimal); periods are UTC calendar quarters.
 */
import { isActionOverdue, type ActionStatus, type Decision, type Outcome } from "./committee";

export interface KpiAgendaRow {
  id: string;
  meetingId: string;
  title: string;
  itemId: string | null;
  sourceKind: string;
  sourceRef: string | null;
  createdAt: string;
  decidedAt: string | null;
  outcome: Outcome | null;
  decision: Decision | null;
  appliedAt: string | null;
}
export interface KpiMeetingRow {
  id: string;
  status: "draft" | "review" | "held" | "finalized";
  meetsAt: string;
}
export interface KpiAttendanceRow {
  meetingId: string;
  memberId: string;
  status: "invited" | "present" | "absent" | "apologised";
}
export interface KpiMemberRow {
  id: string;
  fullName: string;
  isSample: boolean;
  active: boolean;
}
export interface KpiActionRow {
  status: ActionStatus;
  dueDate: string | null;
}
export interface KpiInput {
  agenda: KpiAgendaRow[];
  meetings: KpiMeetingRow[];
  attendance: KpiAttendanceRow[];
  members: KpiMemberRow[];
  actions: KpiActionRow[];
}

export type KpiWindow = "12m" | "all";
export const KPI_WINDOWS: { id: KpiWindow; label: string }[] = [
  { id: "12m", label: "Last 12 months" },
  { id: "all", label: "All time" },
];

export interface MemberAttendance {
  memberId: string;
  fullName: string;
  isSample: boolean;
  active: boolean;
  present: number;
  listed: number;
  /** present / listed, 0..1 */
  rate: number;
}
export interface RepeatDeferral {
  key: string;
  title: string;
  deferrals: number;
  /** Latest recorded outcome for the technology (may be a later decision). */
  latest: Outcome | null;
}
export interface PeriodBucket {
  key: string;
  approved: number;
  rejected: number;
  deferred: number;
  changesRequested: number;
  total: number;
}
export interface CommitteeKpis {
  decisions: number;
  avgDaysToDecision: number | null;
  attendance: MemberAttendance[];
  /** Overall present / listed over held and finalized meetings in the window, 0..1 (null without data). */
  attendanceRate: number | null;
  repeatDeferrals: RepeatDeferral[];
  approvedChanges: number;
  appliedChanges: number;
  /** appliedChanges / approvedChanges, 0..1 (null when nothing approved changes the radar). */
  appliedRate: number | null;
  medianDaysToApply: number | null;
  openActions: number;
  overdueActions: number;
  perPeriod: PeriodBucket[];
}

const DAY = 86_400_000;
const time = (iso: string | null | undefined) => {
  const t = iso ? new Date(iso).getTime() : NaN;
  return Number.isNaN(t) ? null : t;
};
const round1 = (n: number) => Math.round(n * 10) / 10;
export const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};
/** "2026-Q4" for a timestamp (UTC). */
export const quarterKey = (t: number) => {
  const d = new Date(t);
  return `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
};
const RADAR_CHANGE = new Set<Decision>(["add", "move", "remove"]);
/** Same technology across meetings: radar item, else the source request, else the title. */
export const technologyKey = (
  a: Pick<KpiAgendaRow, "itemId" | "sourceKind" | "sourceRef" | "title">,
) =>
  a.itemId
    ? `item:${a.itemId}`
    : a.sourceRef
      ? `${a.sourceKind}:${a.sourceRef}`
      : `title:${a.title.trim().toLowerCase()}`;

export function committeeKpis(
  input: KpiInput,
  window: KpiWindow = "12m",
  now: Date = new Date(),
): CommitteeKpis {
  const since = window === "all" ? -Infinity : now.getTime() - 365 * DAY;
  const inWindow = (t: number | null) => t !== null && t >= since && t <= now.getTime();
  const decided = input.agenda.filter((a) => a.outcome && inWindow(time(a.decidedAt)));

  const leadDays = decided
    .map((a) => ((time(a.decidedAt) ?? 0) - (time(a.createdAt) ?? 0)) / DAY)
    .filter((d) => Number.isFinite(d) && d >= 0);
  const avgDaysToDecision = leadDays.length
    ? round1(leadDays.reduce((s, d) => s + d, 0) / leadDays.length)
    : null;

  const sessions = new Set(
    input.meetings
      .filter((m) => (m.status === "held" || m.status === "finalized") && inWindow(time(m.meetsAt)))
      .map((m) => m.id),
  );
  const byMember = new Map<string, { present: number; listed: number }>();
  for (const r of input.attendance) {
    if (!sessions.has(r.meetingId)) continue;
    const c = byMember.get(r.memberId) ?? { present: 0, listed: 0 };
    c.listed += 1;
    if (r.status === "present") c.present += 1;
    byMember.set(r.memberId, c);
  }
  const members = new Map(input.members.map((m) => [m.id, m]));
  const attendance: MemberAttendance[] = [...byMember.entries()]
    .map(([memberId, c]) => {
      const m = members.get(memberId);
      return {
        memberId,
        fullName: m?.fullName ?? "—",
        isSample: m?.isSample ?? false,
        active: m?.active ?? false,
        present: c.present,
        listed: c.listed,
        rate: c.listed ? c.present / c.listed : 0,
      };
    })
    .sort((a, b) => b.rate - a.rate || a.fullName.localeCompare(b.fullName));
  const listedTotal = attendance.reduce((s, a) => s + a.listed, 0);
  const attendanceRate = listedTotal
    ? attendance.reduce((s, a) => s + a.present, 0) / listedTotal
    : null;

  // Deferrals count across all decisions in the window for the same technology.
  const groups = new Map<string, KpiAgendaRow[]>();
  for (const a of decided) {
    const k = technologyKey(a);
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }
  const repeatDeferrals: RepeatDeferral[] = [...groups.entries()]
    .map(([key, rows]) => {
      const sorted = [...rows].sort((x, y) => (time(y.decidedAt) ?? 0) - (time(x.decidedAt) ?? 0));
      return {
        key,
        title: sorted[0]!.title,
        deferrals: rows.filter((r) => r.outcome === "deferred").length,
        latest: sorted[0]!.outcome,
      };
    })
    .filter((g) => g.deferrals >= 2)
    .sort((a, b) => b.deferrals - a.deferrals || a.title.localeCompare(b.title));

  const approved = decided.filter(
    (a) => a.outcome === "approved" && a.decision && RADAR_CHANGE.has(a.decision),
  );
  const applied = approved.filter((a) => time(a.appliedAt) !== null);
  const applyDays = applied
    .map((a) => ((time(a.appliedAt) ?? 0) - (time(a.decidedAt) ?? 0)) / DAY)
    .filter((d) => Number.isFinite(d) && d >= 0);
  const med = median(applyDays);

  const open = input.actions.filter((a) => a.status !== "done");
  const buckets = new Map<string, PeriodBucket>();
  for (const a of decided) {
    const k = quarterKey(time(a.decidedAt)!);
    const b = buckets.get(k) ?? {
      key: k,
      approved: 0,
      rejected: 0,
      deferred: 0,
      changesRequested: 0,
      total: 0,
    };
    if (a.outcome === "approved") b.approved += 1;
    else if (a.outcome === "rejected") b.rejected += 1;
    else if (a.outcome === "deferred") b.deferred += 1;
    else b.changesRequested += 1;
    b.total += 1;
    buckets.set(k, b);
  }

  return {
    decisions: decided.length,
    avgDaysToDecision,
    attendance,
    attendanceRate,
    repeatDeferrals,
    approvedChanges: approved.length,
    appliedChanges: applied.length,
    appliedRate: approved.length ? applied.length / approved.length : null,
    medianDaysToApply: med === null ? null : round1(med),
    openActions: open.length,
    overdueActions: open.filter((a) => isActionOverdue(a, now)).length,
    perPeriod: [...buckets.values()].sort((a, b) => a.key.localeCompare(b.key)),
  };
}
