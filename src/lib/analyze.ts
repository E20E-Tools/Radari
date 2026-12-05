import { ringKey, type TKey } from "@/lib/i18n";
import { RINGS, type RadarItem, type RingId } from "./radar-types";
import { historyWeeks, monthDays } from "./history-period";

/** Analyze pages in sub-navigation order. `staff` mirrors the default menu's editor/admin-only entries. */
export type AnalyzePath =
  | "/ai-suggest"
  | "/trends"
  | "/history"
  | "/timeline"
  | "/compare"
  | "/inspector"
  | "/dependencies";
export const ANALYZE_PAGES: { to: AnalyzePath; label: string; staff: boolean }[] = [
  { to: "/ai-suggest", label: "AI Suggest", staff: true },
  { to: "/trends", label: "Trends", staff: true },
  { to: "/history", label: "History", staff: false },
  { to: "/timeline", label: "Over time", staff: false },
  { to: "/compare", label: "Compare", staff: false },
  { to: "/inspector", label: "Inspector", staff: false },
  { to: "/dependencies", label: "Dependencies", staff: true },
];

/** Pages the sub-navigation may show: feature allowed and, for staff pages, an editor/admin. Display only — routes keep their own gates. */
export function analyzeNav(isStaff: boolean, pathAllowed: (path: string) => boolean) {
  return ANALYZE_PAGES.filter((p) => (!p.staff || isStaff) && pathAllowed(p.to));
}

export interface FacetFilter {
  q: string;
  quadrants: string[];
  rings: RingId[];
}
export const EMPTY_FILTER: FacetFilter = { q: "", quadrants: [], rings: [] };

export const isFiltered = (f: FacetFilter) =>
  f.q.trim() !== "" || f.quadrants.length > 0 || f.rings.length > 0;

/** Shared filter rule: text matches any provided string (case-insensitive); empty facet lists match all. */
export function matchesFacets(
  row: { text: (string | null | undefined)[]; quadrant?: string | null; ring?: string | null },
  f: FacetFilter,
): boolean {
  const q = f.q.trim().toLowerCase();
  if (q && !row.text.some((t) => (t ?? "").toLowerCase().includes(q))) return false;
  if (f.quadrants.length && !f.quadrants.includes(row.quadrant ?? "")) return false;
  if (f.rings.length && !f.rings.includes(row.ring as RingId)) return false;
  return true;
}

export function toggleIn<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/** Clamped step through an ordered list (used by period sliders and Play). */
export function stepIndex(index: number, length: number, delta: number): number {
  if (length <= 0) return 0;
  return Math.min(length - 1, Math.max(0, index + delta));
}

export type Granularity = "year" | "quarter" | "month" | "week";
export interface PeriodStep {
  key: string;
  label: string;
  start: string;
  end: string;
}
const iso = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const MONTH = (y: number, m: number, locale = "en") =>
  new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  );

/** Ordered snapshot periods (oldest → newest) from the first recorded year until today; ends never pass today. */
export function periodSteps(firstYear: number, today: string, g: Granularity): PeriodStep[] {
  const locale = "en";
  const weekPrefix = "W";
  const ty = Number(today.slice(0, 4));
  const tm = Number(today.slice(5, 7));
  const cap = (d: string) => (d > today ? today : d);
  const out: PeriodStep[] = [];
  for (let y = Math.min(firstYear, ty); y <= ty; y++) {
    if (g === "year") {
      out.push({ key: `${y}`, label: `${y}`, start: iso(y, 1, 1), end: cap(iso(y, 12, 31)) });
      continue;
    }
    if (g === "quarter") {
      for (let q = 1; q <= (y === ty ? Math.ceil(tm / 3) : 4); q++) {
        const em = q * 3;
        out.push({
          key: `${y}-Q${q}`,
          label: `Q${q} ${y}`,
          start: iso(y, em - 2, 1),
          end: cap(iso(y, em, monthDays(y, em))),
        });
      }
      continue;
    }
    for (let m = 1; m <= (y === ty ? tm : 12); m++) {
      if (g === "month") {
        out.push({
          key: iso(y, m, 1).slice(0, 7),
          label: MONTH(y, m, locale),
          start: iso(y, m, 1),
          end: cap(iso(y, m, monthDays(y, m))),
        });
      } else {
        for (const w of historyWeeks(y, m, today))
          out.push({
            key: `${iso(y, m, 1).slice(0, 7)}-w${w.value}`,
            label: `${MONTH(y, m, locale)} · ${weekPrefix}${w.value}`,
            start: iso(y, m, w.start),
            end: cap(iso(y, m, w.end)),
          });
      }
    }
  }
  return out;
}

export interface SnapshotDiff {
  entered: RadarItem[];
  moved: { item: RadarItem; from: RingId; to: RingId }[];
  left: RadarItem[];
}
/** What changed between two snapshots (by id). */
export function snapshotDiff(prev: RadarItem[], cur: RadarItem[]): SnapshotDiff {
  const before = new Map(prev.map((i) => [i.id, i]));
  const now = new Set(cur.map((i) => i.id));
  const entered: RadarItem[] = [];
  const moved: SnapshotDiff["moved"] = [];
  for (const i of cur) {
    const p = before.get(i.id);
    if (!p) entered.push(i);
    else if (p.ring !== i.ring) moved.push({ item: i, from: p.ring, to: i.ring });
  }
  return { entered, moved, left: prev.filter((i) => !now.has(i.id)) };
}

/** Groups dated rows by YYYY-MM, newest month first, keeping row order inside a month. */
export function groupByMonth<T extends { date: string }>(
  rows: T[],
): { month: string; rows: T[] }[] {
  const map = new Map<string, T[]>();
  for (const r of [...rows].sort((a, b) => b.date.localeCompare(a.date))) {
    const k = r.date.slice(0, 7);
    map.set(k, [...(map.get(k) ?? []), r]);
  }
  return [...map].map(([month, rows]) => ({ month, rows }));
}

export const pct = (part: number, total: number) => (total ? Math.round((part / total) * 100) : 0);

export function ringCounts(items: { ring: RingId }[]): Record<RingId, number> {
  const c = { adopt: 0, trial: 0, assess: 0, hold: 0 } as Record<RingId, number>;
  for (const i of items) if (RINGS.includes(i.ring)) c[i.ring]++;
  return c;
}

/** Sankey layout: stacks from-ring nodes on the left and to-ring nodes on the right, sized by flow totals. */
export function sankeyLayout(
  flows: { from: RingId; to: RingId; count: number }[],
  height: number,
  gap = 14,
) {
  const total = flows.reduce((s, f) => s + f.count, 0);
  const usable = Math.max(1, height - gap * (RINGS.length - 1));
  const scale = total ? usable / total : 0;
  const side = (key: "from" | "to") => {
    let y = 0;
    return RINGS.map((ring) => {
      const value = flows.filter((f) => f[key] === ring).reduce((s, f) => s + f.count, 0);
      const node = { ring, value, y, h: value * scale };
      y += node.h + (value ? gap : 0);
      return node;
    });
  };
  const left = side("from");
  const right = side("to");
  const lo = new Map(left.map((n) => [n.ring, n.y]));
  const ro = new Map(right.map((n) => [n.ring, n.y]));
  const links = [...flows]
    .sort(
      (a, b) =>
        RINGS.indexOf(a.from) - RINGS.indexOf(b.from) || RINGS.indexOf(a.to) - RINGS.indexOf(b.to),
    )
    .map((f) => {
      const w = f.count * scale;
      const y0 = lo.get(f.from)! + w / 2;
      const y1 = ro.get(f.to)! + w / 2;
      lo.set(f.from, lo.get(f.from)! + w);
      ro.set(f.to, ro.get(f.to)! + w);
      return { ...f, y0, y1, w };
    });
  return { left, right, links, total };
}

export type TimelineKind = "in" | "up" | "down" | "out";
/** Classifies a history step: first entry, moved towards Adopt ("in"), away from it, or into Hold ("left"). Same ring → null. */
export function timelineKind(prev: RingId | undefined, next: RingId): TimelineKind | null {
  if (!prev) return "in";
  if (prev === next) return null;
  if (next === "hold") return "out";
  return RINGS.indexOf(next) < RINGS.indexOf(prev) ? "up" : "down";
}

/** Browser download of generated text (CSV gets a BOM so Excel reads UTF-8). */
export function downloadText(text: string, filename: string, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob(["\uFEFF" + text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const ringNames = (t: (k: TKey) => string) =>
  Object.fromEntries(RINGS.map((r) => [r, t(ringKey(r))])) as Record<RingId, string>;
