import { z } from "zod";
import type { Category, RadarItem } from "./radar-types";
import { RINGS, STATUSES } from "./radar-types";
import type { ReportTable } from "./report-data";
import { historyDay } from "./history-date";

/**
 * AI report and dashboard builder (Nov 2026): the declarative "view spec".
 *
 * The AI never writes SQL or code. It returns a small JSON spec built only from the allow-listed
 * sources, fields, filter operators, groupings and chart types below. The server re-validates the
 * spec (`parseViewSpec`), then runs it in plain TypeScript (`runViewSpec`) over the radar rows the
 * caller's own session could read, so a spec can never show more than the person could open.
 * Saved dashboard panels store the spec, never results, and are re-validated on every read.
 */

export const VIEW_SPEC_VERSION = 1;
export const VIEW_SOURCES = ["technologies", "history"] as const;
export type ViewSource = (typeof VIEW_SOURCES)[number];
export const VIEW_DISPLAYS = ["table", "kpi", "bar", "stacked_bar", "pie", "line"] as const;
export type ViewDisplay = (typeof VIEW_DISPLAYS)[number];
export const VIEW_OPS = [
  "eq",
  "neq",
  "in",
  "contains",
  "empty",
  "not_empty",
  "before",
  "after",
  "last_days",
  "next_days",
  "overdue",
] as const;
export type ViewOp = (typeof VIEW_OPS)[number];
export const DATE_BUCKETS = ["none", "month", "quarter", "year"] as const;
export type DateBucket = (typeof DATE_BUCKETS)[number];
export const SORTS = ["value_desc", "value_asc", "label_asc", "label_desc"] as const;

type FieldType = "text" | "category" | "multi" | "date" | "bool";
type Row = Record<string, string | string[] | boolean>;
interface FieldDef {
  label: string;
  type: FieldType;
  /** Whether the field may be used to group (long free text may not). */
  group: boolean;
}

const TECH_FIELDS = {
  name: { label: "Technology", type: "text", group: true },
  quadrant: { label: "Quadrant", type: "category", group: true },
  ring: { label: "Ring", type: "category", group: true },
  status: { label: "Change status", type: "category", group: true },
  badge: { label: "Label", type: "category", group: true },
  tags: { label: "Tags", type: "multi", group: true },
  teams: { label: "Teams", type: "multi", group: true },
  techChampion: { label: "Technology champion", type: "category", group: true },
  license: { label: "License", type: "category", group: true },
  securityStatus: { label: "Security status", type: "category", group: true },
  recommendedAlternative: { label: "Recommended alternative", type: "text", group: false },
  nextReviewDate: { label: "Next review date", type: "date", group: true },
  lastMoved: { label: "Last ring change", type: "date", group: true },
  hasDocumentation: { label: "Has documentation link", type: "bool", group: true },
  hasAdr: { label: "Has ADR link", type: "bool", group: true },
  description: { label: "Description", type: "text", group: false },
} as const satisfies Record<string, FieldDef>;
const HISTORY_FIELDS = {
  date: { label: "Date", type: "date", group: true },
  technology: { label: "Technology", type: "text", group: true },
  quadrant: { label: "Quadrant", type: "category", group: true },
  ring: { label: "Ring", type: "category", group: true },
  note: { label: "Note", type: "text", group: false },
} as const satisfies Record<string, FieldDef>;

export const VIEW_FIELDS: Record<ViewSource, Record<string, FieldDef>> = {
  technologies: TECH_FIELDS,
  history: HISTORY_FIELDS,
};
export const ALL_FIELD_KEYS = [
  ...new Set([...Object.keys(TECH_FIELDS), ...Object.keys(HISTORY_FIELDS)]),
] as [string, ...string[]];

const OPS_BY_TYPE: Record<FieldType, readonly ViewOp[]> = {
  text: ["eq", "neq", "in", "contains", "empty", "not_empty"],
  category: ["eq", "neq", "in", "contains", "empty", "not_empty"],
  multi: ["eq", "neq", "in", "contains", "empty", "not_empty"],
  date: ["empty", "not_empty", "before", "after", "last_days", "next_days", "overdue"],
  bool: ["eq"],
};

export const LIMITS = {
  prompt: 600,
  title: 120,
  description: 400,
  blocks: { report: 4, dashboard: 6 },
  filters: 8,
  columns: 12,
  groupBy: 2,
  values: 20,
  value: 120,
  rows: 500,
  days: 3650,
  /** Saved dashboard panels per person (also enforced by the database). */
  panels: 24,
} as const;

const short = (max: number) => z.string().trim().max(max);
const filterSchema = z
  .object({
    field: z.enum(ALL_FIELD_KEYS),
    op: z.enum(VIEW_OPS),
    value: short(LIMITS.value).default(""),
    values: z.array(short(LIMITS.value)).max(LIMITS.values).default([]),
    days: z.number().int().min(0).max(LIMITS.days).default(0),
  })
  .strict();
const blockSchema = z
  .object({
    title: short(LIMITS.title).min(1),
    source: z.enum(VIEW_SOURCES),
    display: z.enum(VIEW_DISPLAYS),
    filters: z.array(filterSchema).max(LIMITS.filters).default([]),
    columns: z.array(z.enum(ALL_FIELD_KEYS)).max(LIMITS.columns).default([]),
    groupBy: z.array(z.enum(ALL_FIELD_KEYS)).max(LIMITS.groupBy).default([]),
    dateBucket: z.enum(DATE_BUCKETS).default("none"),
    sort: z.enum(SORTS).default("value_desc"),
    limit: z.number().int().min(1).max(LIMITS.rows).default(100),
  })
  .strict();
export const viewSpecSchema = z
  .object({
    version: z.literal(VIEW_SPEC_VERSION),
    kind: z.enum(["report", "dashboard"]),
    title: short(LIMITS.title).min(1),
    description: short(LIMITS.description).default(""),
    blocks: z.array(blockSchema).min(1).max(LIMITS.blocks.dashboard),
  })
  .strict();
/** The spec's outer shape; each block is then checked on its own so one bad block cannot sink the rest. */
const specShellSchema = viewSpecSchema.extend({
  blocks: z.array(z.unknown()).min(1).max(LIMITS.blocks.dashboard),
});
export type ViewFilter = z.infer<typeof filterSchema>;
export type ViewBlock = z.infer<typeof blockSchema>;
export type ViewSpec = z.infer<typeof viewSpecSchema>;
export type ViewKind = ViewSpec["kind"];

/** Why one block was rejected; returned to the person so a narrowed view is never silent. */
function blockProblem(b: ViewBlock): string | null {
  const fields = VIEW_FIELDS[b.source];
  const def = (k: string) => fields[k];
  for (const f of b.filters) {
    const d = def(f.field);
    if (!d) return `“${f.field}” is not a ${b.source} field.`;
    if (!OPS_BY_TYPE[d.type].includes(f.op)) return `“${f.op}” cannot be used on ${d.label}.`;
    if ((f.op === "before" || f.op === "after") && !/^\d{4}-\d{2}-\d{2}$/.test(f.value))
      return `${d.label} needs a YYYY-MM-DD date.`;
    if ((f.op === "last_days" || f.op === "next_days") && f.days < 1)
      return `${d.label} needs a number of days.`;
    if (f.op === "in" && f.values.length === 0) return `${d.label} needs at least one value.`;
    if ((f.op === "eq" || f.op === "neq" || f.op === "contains") && !f.value)
      return `${d.label} needs a value.`;
    if (d.type === "bool" && f.value !== "true" && f.value !== "false")
      return `${d.label} needs true or false.`;
  }
  for (const c of b.columns) if (!def(c)) return `“${c}” is not a ${b.source} field.`;
  for (const g of b.groupBy) {
    const d = def(g);
    if (!d) return `“${g}” is not a ${b.source} field.`;
    if (!d.group) return `${d.label} cannot be grouped.`;
  }
  if (new Set(b.groupBy).size !== b.groupBy.length) return "A field is grouped twice.";
  if (b.dateBucket !== "none" && !b.groupBy.some((g) => def(g)?.type === "date"))
    return "A date bucket needs a date grouping.";
  const charted = b.display !== "table" && b.display !== "kpi";
  if (charted && b.groupBy.length === 0) return "A chart needs at least one grouping.";
  if ((b.display === "pie" || b.display === "line" || b.display === "bar") && b.groupBy.length > 1)
    return "This chart type takes one grouping.";
  if (b.display === "stacked_bar" && b.groupBy.length !== 2)
    return "A stacked bar chart needs two groupings.";
  if (b.display === "kpi" && b.groupBy.length > 0) return "A single number cannot be grouped.";
  return null;
}

// ---------- tidying the AI's reply ----------
// The model sees the JSON Schema only as text, so its reply can carry nulls, out-of-range numbers,
// over-long text or a field name it made up. These are tidied (clamped, cut, removed and reported)
// before the strict check, so a small slip no longer rejects the whole view. Unknown sources,
// operators, displays and extra keys are still refused by the strict schema.
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const cut = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : v);
const clampInt = (v: unknown, min: number, max: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : v;
/** Removes null values so the schema's defaults apply. */
const noNulls = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null));
const FIELD_KEY_SET = new Set<string>(ALL_FIELD_KEYS);

function tidyFilter(f: unknown): unknown {
  if (!isObj(f)) return f;
  const o = noNulls(f);
  return {
    ...o,
    value:
      typeof o["value"] === "number" || typeof o["value"] === "boolean"
        ? String(o["value"])
        : cut(o["value"], LIMITS.value),
    ...(Array.isArray(o["values"])
      ? { values: o["values"].slice(0, LIMITS.values).map((v) => cut(v, LIMITS.value)) }
      : {}),
    days: clampInt(o["days"], 0, LIMITS.days),
  };
}

function tidyBlock(b: unknown, notes: string[]): unknown {
  if (!isObj(b)) return b;
  const o = noNulls(b);
  const title = cut(o["title"], LIMITS.title);
  const known = (list: unknown, what: string) => {
    if (!Array.isArray(list)) return list;
    const unknown = list.filter((k) => typeof k !== "string" || !FIELD_KEY_SET.has(k));
    if (unknown.length)
      notes.push(
        `${typeof title === "string" && title ? title : "A part"}: left out ${what} ${unknown.map(String).join(", ")} (not a radar field).`,
      );
    return list.filter((k) => typeof k === "string" && FIELD_KEY_SET.has(k));
  };
  return {
    ...o,
    title,
    ...(Array.isArray(o["filters"])
      ? { filters: o["filters"].slice(0, LIMITS.filters).map(tidyFilter) }
      : {}),
    ...(Array.isArray(o["columns"])
      ? { columns: (known(o["columns"], "column") as unknown[]).slice(0, LIMITS.columns) }
      : {}),
    // The model writes 0 (or less) for "no limit given", as it does for unused filter parts.
    ...(typeof o["limit"] === "number" && o["limit"] < 1
      ? { limit: undefined }
      : { limit: clampInt(o["limit"], 1, LIMITS.rows) }),
  };
}

function tidySpec(raw: unknown, notes: string[]): unknown {
  if (!isObj(raw)) return raw;
  const o = noNulls(raw);
  return {
    ...o,
    title: cut(o["title"], LIMITS.title),
    description: cut(o["description"], LIMITS.description),
    ...(Array.isArray(o["blocks"]) ? { blocks: o["blocks"].map((b) => tidyBlock(b, notes)) } : {}),
  };
}

/** Where the first schema problem is, e.g. "blocks.0.display", for the person and for support. */
function issueAt(error: z.ZodError): string {
  const i = error.issues[0];
  return i ? (i.path.length ? i.path.join(".") : "shape") : "shape";
}
const blockTitle = (b: unknown, i: number) =>
  isObj(b) && typeof b["title"] === "string" && b["title"].trim()
    ? b["title"].trim()
    : `Part ${i + 1}`;

export type ParsedSpec =
  { ok: true; spec: ViewSpec; dropped: string[] } | { ok: false; error: string };

/**
 * Validates an untrusted spec (from the AI, browser storage or a saved panel). Blocks that break a
 * rule are dropped with a reason; a spec with no valid block is refused.
 */
export function parseViewSpec(raw: unknown, kind?: ViewKind): ParsedSpec {
  const notes: string[] = [];
  const shell = specShellSchema.safeParse(tidySpec(raw, notes));
  if (!shell.success)
    return { ok: false, error: `The view description was not valid (${issueAt(shell.error)}).` };
  if (kind && shell.data.kind !== kind)
    return { ok: false, error: "The view description was not valid (wrong screen)." };
  const dropped: string[] = [...notes];
  const parsedBlocks: ViewBlock[] = [];
  shell.data.blocks.forEach((b, i) => {
    const r = blockSchema.safeParse(b);
    if (r.success) parsedBlocks.push(r.data);
    else
      dropped.push(
        `${blockTitle(b, i)}: uses an option the radar does not support (${issueAt(r.error)}).`,
      );
  });
  const spec: ViewSpec = { ...shell.data, blocks: parsedBlocks };
  const blocks = spec.blocks.slice(0, LIMITS.blocks[spec.kind]).filter((b) => {
    const problem = blockProblem(b);
    if (problem) dropped.push(`${b.title}: ${problem}`);
    return !problem;
  });
  if (spec.blocks.length > LIMITS.blocks[spec.kind])
    dropped.push(`Only the first ${LIMITS.blocks[spec.kind]} parts were kept.`);
  if (!blocks.length)
    return {
      ok: false,
      error: `The AI could not build a valid view${dropped[0] ? ` (${dropped[0]})` : ""}. Try rephrasing.`,
    };
  return { ok: true, spec: { ...spec, blocks }, dropped };
}

// ---------- the AI's reply schema (lenient JSON Schema; parseViewSpec is the real check) ----------
const str = (maxLength: number) => ({ type: "string", maxLength }) as const;
const enumOf = (values: readonly string[]) => ({ type: "string", enum: [...values] }) as const;
const obj = (properties: Record<string, unknown>) => ({
  type: "object",
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
export const VIEW_SPEC_SCHEMA = obj({
  version: { type: "integer", enum: [VIEW_SPEC_VERSION] },
  kind: enumOf(["report", "dashboard"]),
  title: str(LIMITS.title),
  description: str(LIMITS.description),
  blocks: {
    type: "array",
    minItems: 1,
    maxItems: LIMITS.blocks.dashboard,
    items: obj({
      title: str(LIMITS.title),
      source: enumOf(VIEW_SOURCES),
      display: enumOf(VIEW_DISPLAYS),
      filters: {
        type: "array",
        maxItems: LIMITS.filters,
        items: obj({
          field: enumOf(ALL_FIELD_KEYS),
          op: enumOf(VIEW_OPS),
          value: str(LIMITS.value),
          values: { type: "array", maxItems: LIMITS.values, items: str(LIMITS.value) },
          days: { type: "integer" },
        }),
      },
      columns: { type: "array", maxItems: LIMITS.columns, items: enumOf(ALL_FIELD_KEYS) },
      groupBy: { type: "array", maxItems: LIMITS.groupBy, items: enumOf(ALL_FIELD_KEYS) },
      dateBucket: enumOf(DATE_BUCKETS),
      sort: enumOf(SORTS),
      limit: { type: "integer" },
    }),
  },
});

/** Instructions describing the allow-list; the model sees names and labels, never radar rows. */
export function viewInstructions(kind: ViewKind, categories: { id: string; name: string }[]) {
  const fieldList = (s: ViewSource) =>
    Object.entries(VIEW_FIELDS[s])
      .map(([k, d]) => `${k} (${d.type}${d.group ? "" : ", not groupable"})`)
      .join(", ");
  return (
    `Turn the person's request into a ${kind} specification for the radar's own data. You do not see the data; the server runs your specification. ` +
    `Never write SQL or code. Use only these sources and fields. technologies: ${fieldList("technologies")}. history (one row per ring change): ${fieldList("history")}. ` +
    `Quadrant values: ${categories.map((c) => c.name).join(", ") || "(none)"}. Ring values: ${RINGS.join(", ")}. Change status values: ${STATUSES.join(", ")}. ` +
    'Filter operators: eq, neq, in (values list), contains (text), empty, not_empty for text/category/multi fields; before/after (value YYYY-MM-DD), last_days/next_days (days), overdue (date before today), empty, not_empty for dates; eq with value true/false for booleans. Unused filter parts are "", [] or 0. ' +
    "Displays: table (list rows; set columns, or group to count), kpi (one count, no grouping), bar/pie/line (one grouping), stacked_bar (two groupings). Charts count rows per group. Use dateBucket month/quarter/year when grouping by a date. " +
    `Use at most ${LIMITS.blocks[kind]} blocks${kind === "dashboard" ? ", preferring a few kpi tiles plus one or two charts" : ", mostly tables"}. Set kind to "${kind}" and version to 1. ` +
    "If the request cannot be answered from these fields, return one table block that is the closest useful view and say what is missing in description."
  );
}

// ---------- execution ----------
const splitList = (v: string | undefined) =>
  (v ?? "")
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

/**
 * History entries with a readable date, as `YYYY-MM-DD` (month-only dates become the first of the
 * month, as in `item-status.ts`). Stored rows are untrusted JSON: the public mirror can carry a null
 * date, so entries without a parseable date (or that are not objects) are skipped, never thrown on.
 */
function datedHistory(item: RadarItem): { day: string; ring: string; note: string }[] {
  const list: unknown = item.history;
  if (!Array.isArray(list)) return [];
  const out: { day: string; ring: string; note: string }[] = [];
  for (const h of list as unknown[]) {
    if (!h || typeof h !== "object") continue;
    const e = h as { date?: unknown; ring?: unknown; note?: unknown };
    const day = typeof e.date === "string" ? historyDay(e.date) : null;
    if (!day) continue;
    out.push({
      day,
      ring: typeof e.ring === "string" ? e.ring : "",
      note: typeof e.note === "string" ? e.note : "",
    });
  }
  return out;
}

export function techRows(items: RadarItem[], categories: Category[]): Row[] {
  const q = new Map(categories.map((c) => [c.id, c.name]));
  return items.map((i) => ({
    name: i.name,
    quadrant: q.get(i.quadrant) ?? i.quadrant,
    ring: i.ring,
    status: i.status ?? "",
    badge: i.badge ?? "",
    tags: i.tags ?? [],
    teams: splitList(i.teamsUsing),
    techChampion: i.techChampion ?? "",
    license: i.license ?? "",
    securityStatus: i.securityStatus ?? "",
    recommendedAlternative: i.recommendedAlternative ?? "",
    nextReviewDate: (i.nextReviewDate ?? "").slice(0, 10),
    lastMoved:
      datedHistory(i)
        .map((h) => h.day)
        .sort()
        .at(-1) ?? "",
    hasDocumentation: !!i.documentationUrl?.trim(),
    hasAdr: !!i.adrUrl?.trim(),
    description: i.description ?? "",
  }));
}
export function historyRows(items: RadarItem[], categories: Category[]): Row[] {
  const q = new Map(categories.map((c) => [c.id, c.name]));
  return items.flatMap((i) =>
    datedHistory(i).map((h) => ({
      date: h.day,
      technology: i.name,
      quadrant: q.get(i.quadrant) ?? i.quadrant,
      ring: h.ring,
      note: h.note,
    })),
  );
}

const addDays = (today: string, n: number) => {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const lower = (s: string) => s.toLocaleLowerCase("en");

export function matchesFilter(row: Row, f: ViewFilter, type: FieldType, today: string): boolean {
  const raw = row[f.field];
  const list = Array.isArray(raw) ? raw.map(lower) : [lower(String(raw ?? ""))].filter(Boolean);
  const v = lower(f.value);
  switch (f.op) {
    case "eq":
      return type === "bool" ? String(raw) === f.value : list.includes(v);
    case "neq":
      return !list.includes(v);
    case "in":
      return f.values.some((x) => list.includes(lower(x)));
    case "contains":
      return list.some((x) => x.includes(v));
    case "empty":
      return list.length === 0;
    case "not_empty":
      return list.length > 0;
  }
  const d = String(raw ?? "");
  if (!d) return false;
  switch (f.op) {
    case "before":
      return d < f.value;
    case "after":
      return d > f.value;
    case "last_days":
      return d <= today && d >= addDays(today, -f.days);
    case "next_days":
      return d >= today && d <= addDays(today, f.days);
    case "overdue":
      return d < today;
  }
  return false;
}

function bucket(value: string, b: DateBucket): string {
  if (!value || b === "none") return value;
  if (b === "year") return value.slice(0, 4);
  if (b === "month") return value.slice(0, 7);
  const m = Number(value.slice(5, 7));
  return `${value.slice(0, 4)}-Q${Math.ceil(m / 3)}`;
}
const cellText = (v: Row[string] | undefined) =>
  Array.isArray(v) ? v.join(", ") : typeof v === "boolean" ? (v ? "Yes" : "No") : (v ?? "");

export interface BlockResult {
  title: string;
  display: ViewDisplay;
  /** Every block has a table form: used for screen readers, export and the table display. */
  table: ReportTable;
  /** Chart data: label per group, one value per series (one series unless stacked). */
  series: string[];
  points: { label: string; values: number[] }[];
  total: number;
  truncated: boolean;
}
export interface ViewResult {
  title: string;
  description: string;
  kind: ViewKind;
  blocks: BlockResult[];
}

const NONE = "(none)";

export function runBlock(
  b: ViewBlock,
  rowsBySource: Record<ViewSource, Row[]>,
  today: string,
): BlockResult {
  const fields = VIEW_FIELDS[b.source];
  const rows = rowsBySource[b.source].filter((r) =>
    b.filters.every((f) => matchesFilter(r, f, fields[f.field]!.type, today)),
  );
  const label = (k: string) => fields[k]?.label ?? k;
  const base = { title: b.title, display: b.display, series: [] as string[], points: [] };
  if (b.display === "kpi")
    return {
      ...base,
      table: { name: b.title, headers: ["Count"], rows: [[rows.length]] },
      series: ["Count"],
      points: [{ label: b.title, values: [rows.length] }],
      total: rows.length,
      truncated: false,
    };
  if (b.groupBy.length === 0) {
    const cols = b.columns.length
      ? b.columns
      : b.source === "technologies"
        ? ["name", "quadrant", "ring"]
        : ["date", "technology", "ring", "note"];
    const first = cols[0]!;
    const isDate = fields[first]?.type === "date";
    const descending = b.sort === "label_desc" || (isDate && b.sort === "value_desc");
    const sorted = [...rows].sort((x, y) => {
      const order = cellText(x[first]).localeCompare(cellText(y[first]));
      return descending ? -order : order;
    });
    const shown = sorted.slice(0, b.limit);
    return {
      ...base,
      table: {
        name: b.title,
        headers: cols.map(label),
        rows: shown.map((r) => cols.map((c) => cellText(r[c]))),
      },
      total: rows.length,
      truncated: rows.length > shown.length,
    };
  }
  // Grouped: count rows per group (multi-value fields count a row once per value).
  const keyOf = (r: Row, g: string): string[] => {
    const v = r[g];
    const t = fields[g]!.type;
    if (Array.isArray(v)) return v.length ? v : [NONE];
    if (typeof v === "boolean") return [v ? "Yes" : "No"];
    const s = t === "date" ? bucket(String(v ?? ""), b.dateBucket) : String(v ?? "");
    return [s || NONE];
  };
  const [g1, g2] = b.groupBy as [string, string | undefined];
  const counts = new Map<string, Map<string, number>>();
  const seriesSet = new Set<string>();
  for (const r of rows)
    for (const k1 of keyOf(r, g1))
      for (const k2 of g2 ? keyOf(r, g2) : ["Count"]) {
        seriesSet.add(k2);
        const m = counts.get(k1) ?? counts.set(k1, new Map()).get(k1)!;
        m.set(k2, (m.get(k2) ?? 0) + 1);
      }
  const dateFirst = fields[g1]!.type === "date";
  const ringOrder = (s: string) => (RINGS as string[]).indexOf(s);
  const series = [...seriesSet].sort((a, c) =>
    g2 === "ring" ? ringOrder(a) - ringOrder(c) : a.localeCompare(c),
  );
  let points = [...counts.entries()].map(([k, m]) => ({
    label: k,
    values: series.map((s) => m.get(s) ?? 0),
  }));
  const sum = (p: { values: number[] }) => p.values.reduce((a, c) => a + c, 0);
  const sortBy = dateFirst || b.display === "line" ? "label_asc" : b.sort;
  points.sort((a, c) =>
    sortBy === "value_desc"
      ? sum(c) - sum(a) || a.label.localeCompare(c.label)
      : sortBy === "value_asc"
        ? sum(a) - sum(c) || a.label.localeCompare(c.label)
        : sortBy === "label_desc"
          ? c.label.localeCompare(a.label)
          : g1 === "ring"
            ? ringOrder(a.label) - ringOrder(c.label)
            : a.label.localeCompare(c.label),
  );
  const all = points.length;
  points = points.slice(0, b.limit);
  return {
    ...base,
    series,
    points,
    table: {
      name: b.title,
      headers: g2 ? [label(g1), ...series, "Total"] : [label(g1), "Count"],
      rows: points.map((p) => (g2 ? [p.label, ...p.values, sum(p)] : [p.label, p.values[0] ?? 0])),
    },
    total: rows.length,
    truncated: all > points.length,
  };
}

export function runViewSpec(
  spec: ViewSpec,
  items: RadarItem[],
  categories: Category[],
  today: string,
): ViewResult {
  const rowsBySource: Record<ViewSource, Row[]> = {
    technologies: spec.blocks.some((b) => b.source === "technologies")
      ? techRows(items, categories)
      : [],
    history: spec.blocks.some((b) => b.source === "history") ? historyRows(items, categories) : [],
  };
  return {
    title: spec.title,
    description: spec.description,
    kind: spec.kind,
    blocks: spec.blocks.map((b) => runBlock(b, rowsBySource, today)),
  };
}

/** Export uses the same exporters as the report builder: one table per block. */
export function viewReportTables(result: ViewResult): ReportTable[] {
  const used = new Set<string>();
  return result.blocks.map((b, i) => {
    // Spreadsheet sheet names: 31 characters, no : \ / ? * [ ], unique.
    let name =
      b.title
        .replace(/[:\\/?*[\]]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 28) || `Part ${i + 1}`;
    while (used.has(name.toLowerCase())) name = `${name.slice(0, 26)} ${i + 1}`;
    used.add(name.toLowerCase());
    return { ...b.table, name };
  });
}

/** Plain-English summary of one block's rules, shown under it so people see what ran. */
export function describeBlock(b: ViewBlock): string {
  const fields = VIEW_FIELDS[b.source];
  const label = (k: string) => fields[k]?.label ?? k;
  const filters = b.filters.map((f) => {
    const l = label(f.field);
    switch (f.op) {
      case "eq":
        return `${l} is ${f.value}`;
      case "neq":
        return `${l} is not ${f.value}`;
      case "in":
        return `${l} is one of ${f.values.join(", ")}`;
      case "contains":
        return `${l} contains “${f.value}”`;
      case "empty":
        return `${l} is empty`;
      case "not_empty":
        return `${l} is set`;
      case "before":
        return `${l} before ${f.value}`;
      case "after":
        return `${l} after ${f.value}`;
      case "last_days":
        return `${l} in the last ${f.days} days`;
      case "next_days":
        return `${l} in the next ${f.days} days`;
      case "overdue":
        return `${l} has passed`;
    }
    return l;
  });
  const parts = [
    b.source === "technologies" ? "Technologies" : "Ring changes",
    filters.length ? `where ${filters.join(" and ")}` : "",
    b.groupBy.length
      ? `counted by ${b.groupBy.map(label).join(" and ")}${b.dateBucket !== "none" ? ` (per ${b.dateBucket})` : ""}`
      : "",
  ];
  return parts.filter(Boolean).join(" ");
}

/** Request ids for the budgeted AI call (same shape as the other AI tools). */
export const viewPromptSchema = z.object({
  prompt: z.string().trim().min(3).max(LIMITS.prompt),
  requestId: z
    .string()
    .min(8)
    .max(80)
    .regex(/^[\w-]+$/),
});

/** Guesses which builder a free-text Archy message is for (the person can switch). */
export function guessViewKind(text: string): ViewKind {
  return /\b(dashboard|tiles?|charts?|graphs?|widgets?|pin|kpis?)\b/i.test(text)
    ? "dashboard"
    : "report";
}
