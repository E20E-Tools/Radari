/**
 * Reports view choices (Settings › Appearance › Page layouts › Reports). Presentation only: the
 * same rows, filters, permissions and exports; only how figures and charts are drawn changes.
 * Stored as `settings.reportsViews`; only signed-in admins open reports, so no public projection.
 */
export const FIGURE_VIEWS = ["cards", "trend"] as const;
export const DAILY_VIEWS = ["bars", "heatmap"] as const;
export const MIX_VIEWS = ["bars", "waffle"] as const;

export interface ReportsViews {
  figures: (typeof FIGURE_VIEWS)[number];
  daily: (typeof DAILY_VIEWS)[number];
  mix: (typeof MIX_VIEWS)[number];
  /** Paired bars: ring entries (additions and moves) this quarter against last, per current quadrant. */
  quarterCompare: boolean;
}

export const DEFAULT_REPORTS_VIEWS: ReportsViews = {
  figures: "cards",
  daily: "bars",
  mix: "bars",
  quarterCompare: false,
};

type Info<T> = { id: T; name: string; description: string }[];
export const FIGURE_INFO: Info<ReportsViews["figures"]> = [
  { id: "cards", name: "Number cards", description: "Each visitor figure as a number." },
  {
    id: "trend",
    name: "Cards with trend",
    description:
      "Adds a small line of the daily values under page views, technology views and searches.",
  },
];
export const DAILY_INFO: Info<ReportsViews["daily"]> = [
  { id: "bars", name: "Daily bars", description: "One bar per day." },
  {
    id: "heatmap",
    name: "Calendar heatmap",
    description: "One square per day by week, darker for busier days, with a legend.",
  },
];
export const MIX_INFO: Info<ReportsViews["mix"]> = [
  { id: "bars", name: "Stacked bars", description: "One bar per quadrant split by ring." },
  {
    id: "waffle",
    name: "Waffle",
    description: "One square per technology, grouped by quadrant and coloured by ring.",
  },
];

const pick = <T extends string>(list: readonly T[], v: unknown, fallback: T): T =>
  typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : fallback;

export function parseReportsViews(v: unknown): ReportsViews {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const d = DEFAULT_REPORTS_VIEWS;
  return {
    figures: pick(FIGURE_VIEWS, o["figures"], d.figures),
    daily: pick(DAILY_VIEWS, o["daily"], d.daily),
    mix: pick(MIX_VIEWS, o["mix"], d.mix),
    quarterCompare: o["quarterCompare"] === true,
  };
}

/** SVG polyline points for a sparkline in a `w`×`h` box (flat line when all values are equal). */
export function sparkPoints(values: number[], w = 100, h = 24): string {
  if (values.length === 0) return "";
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const step = values.length > 1 ? w / (values.length - 1) : 0;
  return values
    .map((v, i) => {
      const y = max === min ? h / 2 : h - ((v - min) / span) * h;
      return `${Math.round(i * step * 10) / 10},${Math.round(y * 10) / 10}`;
    })
    .join(" ");
}

/**
 * Calendar heatmap: days in week columns (Sunday first), level 0–4 by share of the busiest day.
 * Days before the first given day in its week are `null` so columns line up.
 */
export function heatmapWeeks(days: { day: string; total: number }[]) {
  const max = Math.max(0, ...days.map((d) => d.total));
  const level = (n: number) => (n <= 0 || max === 0 ? 0 : Math.min(4, Math.ceil((n / max) * 4)));
  const weeks: ({ day: string; total: number; level: number } | null)[][] = [];
  let week: ({ day: string; total: number; level: number } | null)[] = [];
  days.forEach((d, i) => {
    const dow = new Date(`${d.day}T00:00:00Z`).getUTCDay();
    if (i === 0) for (let k = 0; k < dow; k++) week.push(null);
    else if (dow === 0) {
      weeks.push(week);
      week = [];
    }
    week.push({ ...d, level: level(d.total) });
  });
  if (week.length) weeks.push(week);
  return { weeks, max };
}

type HistoryItem = { quadrant: string; history?: { date: string; ring: string }[] };

const quarterStart = (d: Date) =>
  new Date(Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3, 1));

/**
 * Ring moves (first entry or a ring change) per quadrant in the current quarter and the one
 * before it, for paired bars. Quadrants keep the given order.
 */
export function quarterMoves(items: HistoryItem[], quadrants: string[], now = new Date()) {
  const cur = quarterStart(now);
  const prev = new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth() - 3, 1));
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const [c0, p0] = [iso(cur), iso(prev)];
  const out = new Map(quadrants.map((q) => [q, { quadrant: q, current: 0, previous: 0 }]));
  for (const it of items) {
    const row = out.get(it.quadrant);
    if (!row) continue;
    const h = [...(it.history ?? [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    h.forEach((e, i) => {
      if (i > 0 && h[i - 1]?.ring === e.ring) return;
      const d = String(e.date).slice(0, 10);
      if (d >= c0) row.current += 1;
      else if (d >= p0) row.previous += 1;
    });
  }
  return [...out.values()];
}
