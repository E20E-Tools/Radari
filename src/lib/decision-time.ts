import type { TechnologyRequest } from "./technology-requests";

const DAY = 86_400_000;
const days = (a: string, b: string) => Math.max(0, (Date.parse(b) - Date.parse(a)) / DAY);
export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export interface DecisionTimeRow {
  key: string;
  decided: number;
  /** Median days from submitting to the decision. */
  toDecision: number | null;
  /** Median days from approval to publishing on the radar. */
  toPublish: number | null;
}
export interface DecisionTimeReport {
  overall: DecisionTimeRow;
  byKind: DecisionTimeRow[];
  byMonth: DecisionTimeRow[];
  open: {
    count: number;
    medianAge: number | null;
    oldest: { id: string; name: string; days: number }[];
  };
}

type R = Pick<
  TechnologyRequest,
  "id" | "kind" | "status" | "created_at" | "decided_at" | "published_at" | "payload"
>;

function row(key: string, list: R[]): DecisionTimeRow {
  const decided = list.filter((r) => r.decided_at);
  return {
    key,
    decided: decided.length,
    toDecision: median(decided.map((r) => days(r.created_at, r.decided_at!))),
    toPublish: median(
      decided
        .filter((r) => r.status === "approved" && r.published_at)
        .map((r) => days(r.decided_at!, r.published_at!)),
    ),
  };
}

/** How long requests take: submit → decision → published, by type and by month of decision. */
export function decisionTimes(requests: R[], now = new Date(), months = 6): DecisionTimeReport {
  const kinds = ["add", "move", "edit", "remove"] as const;
  const monthKey = (iso: string) => iso.slice(0, 7);
  const keys: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    keys.push(d.toISOString().slice(0, 7));
  }
  const open = requests.filter(
    (r) => !r.decided_at && (r.status === "pending" || r.status === "needs_info"),
  );
  const ages = open.map((r) => ({
    id: r.id,
    name: r.payload?.name ?? "",
    days: days(r.created_at, now.toISOString()),
  }));
  return {
    overall: row("all", requests),
    byKind: kinds
      .map((k) =>
        row(
          k,
          requests.filter((r) => r.kind === k),
        ),
      )
      .filter((r) => r.decided),
    byMonth: keys.map((k) =>
      row(
        k,
        requests.filter((r) => r.decided_at && monthKey(r.decided_at) === k),
      ),
    ),
    open: {
      count: open.length,
      medianAge: median(ages.map((a) => a.days)),
      oldest: ages.sort((a, b) => b.days - a.days).slice(0, 5),
    },
  };
}
