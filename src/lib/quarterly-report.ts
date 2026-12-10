import { quarterRange, recentQuarters } from "./gov";
import { datedHistory } from "./item-moves";
import { RINGS, type RadarItem, type RingId } from "./radar-types";
import { plotBlips } from "./radar-plot";
import { usedBy, type RelationRow } from "./relations";
import { riskScore } from "./tech-quality";

/**
 * Quarterly management report: one calendar quarter of the radar for leadership. Built from the
 * same facts as the executive briefing (ring history, committee decisions) plus the change log,
 * review dates and the shared risk score. Pure: the server loads rows, the PDF renders the result.
 */

export const RING_NAME: Record<RingId, string> = {
  adopt: "Adopt",
  trial: "Trial",
  assess: "Assess",
  hold: "Hold",
};

export const PERIOD_RE = /^\d{4}-Q[1-4]$/;
/** Quarters offered in the picker: the current one and the seven before it. */
export const reportQuarters = (d: Date = new Date()) => recentQuarters(8, d);

/** "2026-Q3" → its first day, the first day after it (exclusive) and a label. */
export function reportPeriod(period: string) {
  const { from, to } = quarterRange(period);
  const [y, q] = period.split("-Q");
  return { since: from.slice(0, 10), until: to.slice(0, 10), label: `Q${q} ${y}` };
}

export interface ChangeEventRow {
  item_id: string;
  operation: string;
  created_at: string;
  before?: unknown;
  after?: unknown;
}
export interface DecisionRow {
  title?: string | null;
  outcome?: string | null;
  decision?: string | null;
  decided_at?: string | null;
  proposed_ring?: string | null;
}
export interface StewardshipRow extends RelationRow {
  owner_team?: string | null;
  owner_user_id?: string | null;
}

export interface QuarterlyReport {
  period: string;
  label: string;
  since: string;
  /** Exclusive end. */
  until: string;
  /** The day overdue reviews and risks are measured on: today, or the quarter's last day. */
  asOf: string;
  generatedAt: string;
  historicalRisk?: boolean;
  undatedTechnologies: number;
  totals: { technologies: number; byRing: Record<RingId, number> };
  movements: { name: string; from: RingId; to: RingId; date: string; towardAdopt: boolean }[];
  added: { name: string; ring: RingId | null; date: string }[];
  retired: { name: string; ring: RingId | null; date: string }[];
  decisions: { title: string; outcome: string; date: string; decision: string }[];
  overdue: { name: string; ring: RingId; due: string }[];
  risks: { name: string; ring: RingId; score: number; level: string; factors: string[] }[];
  radar: {
    categories: { id: string; name: string }[];
    blips: { x: number; y: number; ring: RingId; index: number; name: string }[];
  };
}

/** History dates: YYYY-MM-DD (or longer ISO) as that day, YYYY-MM as the first of the month. */
export function dayOf(v: string | null | undefined): string | null {
  const s = (v ?? "").trim();
  if (/^\d{4}-\d{2}$/.test(s)) return `${s}-01`;
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

const isRing = (v: unknown): v is RingId => RINGS.includes(v as RingId);
const field = (v: unknown, key: string): unknown =>
  v && typeof v === "object" ? (v as Record<string, unknown>)[key] : undefined;
const byDateThenName = <T extends { date: string; name: string }>(a: T, b: T) =>
  a.date.localeCompare(b.date) || a.name.localeCompare(b.name);

export function buildQuarterlyReport(input: {
  period: string;
  items: readonly RadarItem[];
  categories: readonly { id: string; name: string }[];
  stewardship?: readonly StewardshipRow[];
  changeEvents?: readonly ChangeEventRow[];
  decisions?: readonly DecisionRow[];
  now?: Date;
  historicalRisk?: boolean;
}): QuarterlyReport {
  const now = input.now ?? new Date();
  const { since, until, label } = reportPeriod(input.period);
  const today = now.toISOString().slice(0, 10);
  const lastDay = new Date(Date.parse(`${until}T00:00:00Z`) - 86_400_000)
    .toISOString()
    .slice(0, 10);
  const asOf = today < lastDay ? today : lastDay;
  const inPeriod = (day: string | null) => day !== null && day >= since && day <= asOf;
  const events = (input.changeEvents ?? []).filter((e) => inPeriod(dayOf(e.created_at)));
  const creations = new Map<string, ChangeEventRow>();
  for (const event of events) {
    if (event.operation === "create" && !creations.has(event.item_id))
      creations.set(event.item_id, event);
  }
  const timelines = input.items
    .filter((i) => i && typeof i.name === "string" && i.id)
    .flatMap((item) => {
      const history = datedHistory(item.history).filter(({ e }) => isRing(e.ring));
      const recorded = history.filter(({ day }) => day <= asOf);
      const created = creations.get(item.id);
      // Imported items can have a dated timeline without a corresponding change-log insert.
      if (history.length && !recorded.length && !created) return [];
      const creationRing = field(created?.after, "ring");
      const ring = recorded.at(-1)?.e.ring ?? (isRing(creationRing) ? creationRing : item.ring);
      const snapshot = ring === item.ring ? item : { ...item, ring, pos: undefined };
      return [{ item: snapshot, recorded }];
    });
  const items = timelines.map(({ item }) => item);
  const byId = new Map(timelines.map((entry) => [entry.item.id, entry]));

  const byRing = { adopt: 0, trial: 0, assess: 0, hold: 0 } as Record<RingId, number>;
  for (const i of items) if (isRing(i.ring)) byRing[i.ring] += 1;

  const movements = timelines
    .flatMap(({ item, recorded }) =>
      recorded.flatMap(({ e, day }, index) => {
        const prev = recorded[index - 1]?.e;
        if (!prev || !inPeriod(day) || prev.ring === e.ring) return [];
        return [
          {
            name: item.name,
            from: prev.ring,
            to: e.ring,
            date: day,
            towardAdopt: RINGS.indexOf(e.ring) < RINGS.indexOf(prev.ring),
          },
        ];
      }),
    )
    .sort(byDateThenName);

  // New: a "create" in the change log during the quarter, else a first timeline entry in it.
  const added = new Map<string, { name: string; ring: RingId | null; date: string }>();
  for (const e of creations.values()) {
    const day = dayOf(e.created_at);
    const entry = byId.get(e.item_id);
    const name = entry?.item.name ?? String(field(e.after, "name") ?? "");
    if (!name || !day) continue;
    const ring = field(e.after, "ring");
    added.set(e.item_id, {
      name,
      ring: isRing(ring) ? ring : (entry?.recorded[0]?.e.ring ?? null),
      date: day,
    });
  }
  for (const { item, recorded } of timelines) {
    const first = recorded[0];
    if (first && inPeriod(first.day) && !added.has(item.id)) {
      added.set(item.id, { name: item.name, ring: first.e.ring, date: first.day });
    }
  }

  // Retired: removed during the quarter and not back on the radar now.
  const retired = new Map<string, { name: string; ring: RingId | null; date: string }>();
  for (const e of events) {
    const day = dayOf(e.created_at);
    if (e.operation !== "delete" || !day || byId.has(e.item_id)) continue;
    const name = String(field(e.before, "name") ?? "");
    if (!name) continue;
    const ring = field(e.before, "ring");
    retired.set(e.item_id, { name, ring: isRing(ring) ? ring : null, date: day });
  }

  const decisions = (input.decisions ?? [])
    .map((d) => ({
      title: String(d.title ?? "").trim(),
      outcome: String(d.outcome ?? "").trim(),
      date: dayOf(d.decided_at) ?? "",
      decision: String(d.decision ?? "")
        .trim()
        .slice(0, 300),
    }))
    .filter((d) => d.title && inPeriod(d.date || null))
    .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));

  const overdue = items
    .flatMap((i) => {
      const due = dayOf(i.nextReviewDate);
      return due && due < asOf ? [{ name: i.name, ring: i.ring, due }] : [];
    })
    .sort((a, b) => a.due.localeCompare(b.due) || a.name.localeCompare(b.name));

  const stew = input.stewardship ?? [];
  const stewBy = new Map(stew.map((s) => [s.item_id, s]));
  const asOfDate = new Date(`${asOf}T12:00:00Z`);
  const risks = items
    .map((i) => {
      const s = stewBy.get(i.id);
      const ownerless =
        !(s?.owner_team ?? "").trim() && !(i.techChampion ?? "").trim() && !s?.owner_user_id;
      const dependents = new Set(usedBy(i.id, stew).map((d) => d.source)).size;
      const r = riskScore(i, {
        ownerless: !input.historicalRisk && ownerless,
        dependents,
        today: asOfDate,
      });
      return {
        name: i.name,
        ring: i.ring,
        score: r.score,
        level: r.level,
        factors: r.factors.map((f) => f.label),
      };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, 10);

  return {
    period: input.period,
    label,
    since,
    until,
    asOf,
    generatedAt: now.toISOString(),
    historicalRisk: input.historicalRisk ?? false,
    undatedTechnologies: timelines.filter(
      ({ item, recorded }) => !recorded.length && !creations.has(item.id),
    ).length,
    totals: { technologies: items.length, byRing },
    movements,
    added: [...added.values()].sort(byDateThenName),
    retired: [...retired.values()].sort(byDateThenName),
    decisions,
    overdue,
    risks,
    radar: {
      categories: input.categories.map((c) => ({ id: c.id, name: c.name })),
      blips: plotBlips([...items], input.categories).map((b) => ({
        x: b.x,
        y: b.y,
        ring: b.item.ring,
        index: b.index,
        name: b.item.name,
      })),
    },
  };
}

export const reportFileName = (r: Pick<QuarterlyReport, "period">) =>
  `technology-radar-quarterly-report-${r.period.toLowerCase()}.pdf`;

/** Plain-text summary for the scheduled email body (the PDF is attached). */
export function quarterlyReportText(
  r: QuarterlyReport,
  site = "",
): { subject: string; text: string } {
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  const lines = [
    `Technology Radar — quarterly management report, ${r.label}`,
    ...(r.historicalRisk
      ? ["Historical risk scores exclude ownership and dependency factors."]
      : []),
    "",
    `• Radar: ${n(r.totals.technologies, "technology", "technologies")} (${RINGS.map(
      (k) => `${RING_NAME[k]} ${r.totals.byRing[k]}`,
    ).join(" · ")})`,
    `• Ring movements: ${r.movements.length}`,
    `• New: ${r.added.length} · Retired: ${r.retired.length}`,
    `• Committee decisions: ${r.decisions.length}`,
    `• Overdue reviews (on ${r.asOf}): ${r.overdue.length}`,
    `• Top risks: ${
      r.risks
        .slice(0, 3)
        .map((x) => x.name)
        .join(", ") || "none"
    }`,
    "",
    "The full report is attached as a PDF.",
    ...(site ? [`Open the radar: ${site}`] : []),
  ];
  return { subject: `Technology Radar: quarterly report (${r.label})`, text: lines.join("\n") };
}

/** The quarter that has just ended (the one a scheduled run reports on). */
export function previousQuarter(d: Date = new Date()): string {
  return recentQuarters(2, d)[1]!;
}

/** A quarter that has not started yet has nothing to report. */
export function quarterStarted(period: string, now: Date = new Date()): boolean {
  return PERIOD_RE.test(period) && reportPeriod(period).since <= now.toISOString().slice(0, 10);
}
