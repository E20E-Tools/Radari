/** Pure rules for the Governance committee summary (open requests, approvals, decisions by period). */

export type SummaryPeriod =
  "last_30_days" | "this_quarter" | "this_year" | "last_12_months" | "all_time";

export const SUMMARY_PERIODS: { id: SummaryPeriod; label: string }[] = [
  { id: "last_30_days", label: "Last 30 days" },
  { id: "this_quarter", label: "This quarter" },
  { id: "this_year", label: "This year" },
  { id: "last_12_months", label: "Last 12 months" },
  { id: "all_time", label: "All time" },
];

export interface SummaryRequestRow {
  status: string;
  createdAt: string;
}
export interface SummaryDecisionRow {
  action: string;
  createdAt: string;
}
export interface SummaryAgendaRow {
  decision: string | null;
  decidedAt: string | null;
  appliedAt: string | null;
}
export interface SummaryInput {
  requests: SummaryRequestRow[];
  decisions: SummaryDecisionRow[];
  agenda: SummaryAgendaRow[];
}

export const OPEN_REQUEST_STATUSES = ["pending", "needs_info"] as const;
const DAY = 86_400_000;

/** Inclusive start of the period in UTC; null = no lower bound. */
export function periodStart(period: SummaryPeriod, now: Date): Date | null {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  switch (period) {
    case "last_30_days":
      return new Date(now.getTime() - 30 * DAY);
    case "this_quarter":
      return new Date(Date.UTC(y, m - (m % 3), 1));
    case "this_year":
      return new Date(Date.UTC(y, 0, 1));
    case "last_12_months":
      return new Date(Date.UTC(y, m - 11, 1));
    case "all_time":
      return null;
  }
}

export interface TrendBucket {
  key: string;
  label: string;
  submitted: number;
  approved: number;
  rejected: number;
  committeeDecisions: number;
}

export interface CommitteeSummary {
  open: { total: number; pending: number; needsInfo: number; oldestDays: number | null };
  submitted: number;
  approvals: { approved: number; securityApproved: number; rejected: number; needsInfo: number };
  committee: {
    total: number;
    byDecision: Record<string, number>;
    applied: number;
    undecided: number;
  };
  granularity: "week" | "month";
  trend: TrendBucket[];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthKey = (d: Date) =>
  `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
/** Monday-based week start in UTC. */
function weekStart(d: Date): Date {
  const day = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day));
}
const weekKey = (d: Date) => weekStart(d).toISOString().slice(0, 10);

function buckets(start: Date, now: Date, g: "week" | "month"): TrendBucket[] {
  const out: TrendBucket[] = [];
  const empty = { submitted: 0, approved: 0, rejected: 0, committeeDecisions: 0 };
  if (g === "week") {
    for (let d = weekStart(start); d <= now; d = new Date(d.getTime() + 7 * DAY))
      out.push({
        key: weekKey(d),
        label: `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`,
        ...empty,
      });
  } else {
    for (
      let d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
      d <= now;
      d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))
    )
      out.push({
        key: monthKey(d),
        label: `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`,
        ...empty,
      });
  }
  return out;
}

const time = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : null;
};

export function summarizeCommittee(
  input: SummaryInput,
  period: SummaryPeriod,
  now: Date = new Date(),
): CommitteeSummary {
  const nowT = now.getTime();
  const explicitStart = periodStart(period, now);
  const inPeriod = (t: number | null): t is number =>
    t !== null && t <= nowT && (explicitStart === null || t >= explicitStart.getTime());

  // "All time" starts the trend at the earliest recorded activity.
  let start = explicitStart;
  if (!start) {
    const all = [
      ...input.requests.map((r) => time(r.createdAt)),
      ...input.decisions.map((r) => time(r.createdAt)),
      ...input.agenda.map((r) => time(r.decidedAt)),
    ].filter((t): t is number => t !== null && t <= nowT);
    start = new Date(all.length ? Math.min(...all) : nowT);
  }
  const granularity: "week" | "month" = nowT - start.getTime() <= 92 * DAY ? "week" : "month";
  const trend = buckets(start, now, granularity);
  const byKey = new Map(trend.map((b) => [b.key, b]));
  const bucketOf = (t: number) => {
    const d = new Date(t);
    return byKey.get(granularity === "week" ? weekKey(d) : monthKey(d));
  };

  const open = { total: 0, pending: 0, needsInfo: 0, oldestDays: null as number | null };
  let submitted = 0;
  for (const r of input.requests) {
    const t = time(r.createdAt);
    if (r.status === "pending" || r.status === "needs_info") {
      open.total += 1;
      if (r.status === "pending") open.pending += 1;
      else open.needsInfo += 1;
      if (t !== null) {
        const days = Math.max(0, Math.floor((nowT - t) / DAY));
        open.oldestDays = open.oldestDays === null ? days : Math.max(open.oldestDays, days);
      }
    }
    if (inPeriod(t)) {
      submitted += 1;
      const b = bucketOf(t);
      if (b) b.submitted += 1;
    }
  }

  const approvals = { approved: 0, securityApproved: 0, rejected: 0, needsInfo: 0 };
  for (const d of input.decisions) {
    const t = time(d.createdAt);
    if (!inPeriod(t)) continue;
    const b = bucketOf(t);
    if (d.action === "approve") {
      approvals.approved += 1;
      if (b) b.approved += 1;
    } else if (d.action === "security_approve") approvals.securityApproved += 1;
    else if (d.action === "reject") {
      approvals.rejected += 1;
      if (b) b.rejected += 1;
    } else if (d.action === "needs_info") approvals.needsInfo += 1;
  }

  const committee = {
    total: 0,
    byDecision: {} as Record<string, number>,
    applied: 0,
    undecided: 0,
  };
  for (const a of input.agenda) {
    if (!a.decision) {
      committee.undecided += 1;
      continue;
    }
    const t = time(a.decidedAt);
    if (!inPeriod(t)) continue;
    committee.total += 1;
    committee.byDecision[a.decision] = (committee.byDecision[a.decision] ?? 0) + 1;
    if (a.appliedAt) committee.applied += 1;
    const b = bucketOf(t);
    if (b) b.committeeDecisions += 1;
  }

  return { open, submitted, approvals, committee, granularity, trend };
}
