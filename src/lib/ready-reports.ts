import type { Category, RadarItem, RingId } from "./radar-types";
import type { ReportTable } from "./report-data";
import type { TechnologyRequest } from "./technology-requests";
import { displayStatus, kindTitle, STATUS_LABEL } from "./requests";

/** One-click reports built from data the page already has; each returns one exportable table. */
export type ReadyReportId = "summary" | "reviews" | "gaps" | "changes" | "requests" | "decisions";

export interface ReadyReport {
  id: ReadyReportId;
  title: string;
  description: string;
  /** One line shown on the card, e.g. "3 overdue · 5 due in 30 days". */
  headline: string;
  table: ReportTable;
}

const RINGS: RingId[] = ["adopt", "trial", "assess", "hold"];
const RING_LABEL: Record<RingId, string> = {
  adopt: "Adopt",
  trial: "Trial",
  assess: "Assess",
  hold: "Hold",
};
const day = (d: Date) => d.toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) =>
  Math.round((new Date(a).getTime() - new Date(b).getTime()) / 86_400_000);

export function summaryReport(items: RadarItem[], categories: Category[]): ReadyReport {
  const rows = categories.map((c) => {
    const inQ = items.filter((i) => i.quadrant === c.id);
    return [c.name, ...RINGS.map((r) => inQ.filter((i) => i.ring === r).length), inQ.length];
  });
  rows.push(["Total", ...RINGS.map((r) => items.filter((i) => i.ring === r).length), items.length]);
  const newOnes = items.filter((i) => i.status === "new").length;
  return {
    id: "summary",
    title: "Radar summary",
    description: "Technologies per section and ring.",
    headline: `${items.length} technologies · ${newOnes} new`,
    table: {
      name: "Radar summary",
      headers: ["Section", ...RINGS.map((r) => RING_LABEL[r]), "Total"],
      rows,
    },
  };
}

export function reviewReport(items: RadarItem[], today = new Date()): ReadyReport {
  const now = day(today);
  const rows = items
    .map((i) => {
      const d = i.nextReviewDate ?? "";
      const left = d ? daysBetween(d, now) : null;
      const state = !d
        ? "No date"
        : left! < 0
          ? "Overdue"
          : left! <= 30
            ? "Due in 30 days"
            : "Scheduled";
      return { i, d, left, state };
    })
    .filter((x) => x.state !== "Scheduled")
    .sort((a, b) => (a.left ?? 9e9) - (b.left ?? 9e9));
  const overdue = rows.filter((r) => r.state === "Overdue").length;
  const soon = rows.filter((r) => r.state === "Due in 30 days").length;
  return {
    id: "reviews",
    title: "Review status",
    description: "Overdue reviews, reviews due in 30 days and technologies without a review date.",
    headline: `${overdue} overdue · ${soon} due in 30 days`,
    table: {
      name: "Review status",
      headers: ["Technology", "Ring", "Owner", "Next review", "Status", "Days"],
      rows: rows.map(({ i, d, left, state }) => [
        i.name,
        RING_LABEL[i.ring],
        i.techChampion ?? "",
        d,
        state,
        left ?? "",
      ]),
    },
  };
}

const GAP_FIELDS: [keyof RadarItem, string][] = [
  ["techChampion", "Owner"],
  ["license", "Licence"],
  ["securityStatus", "Security"],
  ["nextReviewDate", "Review date"],
  ["whenToUse", "When to use"],
  ["rationale", "Rationale"],
  ["documentationUrl", "Documentation"],
];

export function gapsReport(items: RadarItem[]): ReadyReport {
  const rows = items
    .map((i) => ({
      i,
      missing: GAP_FIELDS.filter(([k]) => !String(i[k] ?? "").trim()).map(([, l]) => l),
    }))
    .filter((x) => x.missing.length)
    .sort((a, b) => b.missing.length - a.missing.length);
  return {
    id: "gaps",
    title: "Data quality",
    description:
      "Technologies missing an owner, licence, security status, review date or guidance.",
    headline: `${rows.length} of ${items.length} technologies have gaps`,
    table: {
      name: "Data quality",
      headers: ["Technology", "Ring", "Missing", "Count"],
      rows: rows.map(({ i, missing }) => [
        i.name,
        RING_LABEL[i.ring],
        missing.join(", "),
        missing.length,
      ]),
    },
  };
}

export function changesReport(items: RadarItem[], days = 90, today = new Date()): ReadyReport {
  const since = day(new Date(today.getTime() - days * 86_400_000));
  const rows: (string | number)[][] = [];
  for (const i of items) {
    const h = [...(i.history ?? [])].sort((a, b) => a.date.localeCompare(b.date));
    h.forEach((e, n) => {
      if (e.date < since) return;
      const from = n > 0 ? RING_LABEL[h[n - 1]!.ring] : "New";
      rows.push([e.date, i.name, from, RING_LABEL[e.ring] ?? e.ring, e.note ?? ""]);
    });
  }
  rows.sort((a, b) => String(b[0]).localeCompare(String(a[0])));
  return {
    id: "changes",
    title: `Changes in the last ${days} days`,
    description: "Every addition and ring move, newest first, with the recorded reason.",
    headline: `${rows.length} changes`,
    table: { name: "Changes", headers: ["Date", "Technology", "From", "To", "Reason"], rows },
  };
}

export function requestsReport(requests: TechnologyRequest[]): ReadyReport {
  const rows = [...requests]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((r) => [
      r.created_at.slice(0, 10),
      r.payload.name,
      kindTitle(r.kind),
      STATUS_LABEL[displayStatus(r)],
      r.payload.requesterName,
      r.payload.department,
      r.decided_at ? r.decided_at.slice(0, 10) : "",
      r.decided_at ? daysBetween(r.decided_at, r.created_at) : "",
    ]);
  const open = requests.filter((r) => r.status === "pending" || r.status === "needs_info").length;
  return {
    id: "requests",
    title: "Requests",
    description: "Every request with its type, status, requester and time to decision.",
    headline: `${requests.length} requests · ${open} open`,
    table: {
      name: "Requests",
      headers: [
        "Sent",
        "Technology",
        "Type",
        "Status",
        "Requester",
        "Department",
        "Decided",
        "Days",
      ],
      rows,
    },
  };
}

export interface DecisionRow {
  ref: number;
  title: string;
  outcome: string;
  decision: string;
  decided_at: string;
  applied: boolean;
}
export function decisionsReport(decisions: DecisionRow[]): ReadyReport {
  const rows = [...decisions]
    .sort((a, b) => b.decided_at.localeCompare(a.decided_at))
    .map((d) => [
      d.decided_at.slice(0, 10),
      `GOV-${d.ref}`,
      d.title,
      d.outcome,
      d.decision,
      d.applied ? "Yes" : "No",
    ]);
  return {
    id: "decisions",
    title: "Committee decisions",
    description:
      "The public decision log: outcome, decision text and whether it reached the radar.",
    headline: `${decisions.length} decisions`,
    table: {
      name: "Committee decisions",
      headers: ["Date", "Ref", "Item", "Outcome", "Decision", "Applied"],
      rows,
    },
  };
}
