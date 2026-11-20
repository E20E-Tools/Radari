import {
  RINGS,
  STATUSES,
  type Category,
  type ChangeStatus,
  type RadarItem,
  type RingId,
} from "./radar-types";
import { validateItemFields } from "./item-field-rules";

/** Canonical template columns, in the order they appear in the sheet. */
export const IMPORT_COLUMNS = [
  "name",
  "quadrant",
  "ring",
  "status",
  "tags",
  "badge",
  "description",
  "rationale",
  "recommendedAlternative",
  "whenToUse",
  "whenNotToUse",
  "techChampion",
  "teamsUsing",
  "license",
  "securityStatus",
  "nextReviewDate",
  "documentationUrl",
  "adrUrl",
  "id",
] as const;

/** Newer optional fields; a blank cell keeps the technology's current value. */
/** Columns written to the downloadable template (English only; Arabic columns in old sheets are ignored). */
export const TEMPLATE_COLUMNS = IMPORT_COLUMNS;

export const EXTRA_COLUMNS = [
  "recommendedAlternative",
  "whenToUse",
  "whenNotToUse",
  "techChampion",
  "teamsUsing",
  "license",
  "securityStatus",
  "nextReviewDate",
  "documentationUrl",
  "adrUrl",
] as const;

/** Ring and change labels accepted in a sheet. */
export const RING_LABELS: Record<RingId, string[]> = {
  adopt: ["adopt", "Adopt"],
  trial: ["trial", "Trial"],
  assess: ["assess", "Assess"],
  hold: ["hold", "Hold"],
};

export const STATUS_LABELS: Record<ChangeStatus, string[]> = {
  new: ["new", "New"],
  "moved-in": ["moved-in", "Moved in"],
  "moved-out": ["moved-out", "Moved out"],
  "no-change": ["no-change", "No change"],
};

export type ImportColumn = (typeof IMPORT_COLUMNS)[number];

/** Header aliases so hand-made sheets still map: "Category" → quadrant. Arabic columns are ignored. */
const HEADER_ALIASES: Record<string, ImportColumn> = {
  name: "name",
  nameen: "name",
  nameenglish: "name",
  technology: "name",
  tech: "name",
  item: "name",
  tool: "name",
  quadrant: "quadrant",
  quadrantname: "quadrant",
  category: "quadrant",
  categoryname: "quadrant",
  quarter: "quadrant",
  ring: "ring",
  ringname: "ring",
  zone: "ring",
  status: "status",
  change: "status",
  tags: "tags",
  badge: "badge",
  label: "badge",
  fixedlabel: "badge",
  badgeen: "badge",
  tag: "tags",
  description: "description",
  overview: "description",
  summary: "description",
  rationale: "rationale",
  reason: "rationale",
  why: "rationale",
  id: "id",
  key: "id",
  ...Object.fromEntries(
    [
      "recommendedAlternative",
      "whenToUse",
      "whenNotToUse",
      "techChampion",
      "teamsUsing",
      "license",
      "securityStatus",
      "nextReviewDate",
      "documentationUrl",
      "adrUrl",
    ].map((c) => [c.toLowerCase(), c]),
  ),
  alternative: "recommendedAlternative",
  champion: "techChampion",
  owner: "techChampion",
  teams: "teamsUsing",
  reviewdate: "nextReviewDate",
  nextreview: "nextReviewDate",
  documentation: "documentationUrl",
  docs: "documentationUrl",
  adr: "adrUrl",
} as Record<string, ImportColumn>;

const normHeader = (h: string) =>
  h
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .trim();

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** Map a sheet's raw header row onto canonical columns. Unknown columns are ignored. */
export function mapHeaders(rawHeaders: string[]): Partial<Record<ImportColumn, string>> {
  const out: Partial<Record<ImportColumn, string>> = {};
  for (const h of rawHeaders) {
    const col = HEADER_ALIASES[normHeader(String(h ?? ""))];
    if (col && !out[col]) out[col] = h;
  }
  return out;
}

/** Headers that no known column name matches (shown so the person can map them with AI). */
export function unmappedHeaders(rawHeaders: string[]): string[] {
  return rawHeaders.filter((h) => h && !HEADER_ALIASES[normHeader(String(h))]);
}

/**
 * Renames columns to canonical field names from a confirmed mapping; "ignore" drops a column.
 * Columns already recognised and absent from the mapping are kept as they are.
 */
export function remapRows(
  rows: Record<string, unknown>[],
  mapping: { column: string; field: string }[],
): Record<string, unknown>[] {
  const to = new Map(mapping.map((m) => [m.column, m.field]));
  return rows.map((r) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(r)) {
      const f = to.get(k);
      if (f === "ignore") continue;
      const key = f && HEADER_ALIASES[normHeader(f)] ? f : k;
      if (!(key in out) || out[key] === "") out[key] = v;
    }
    return out;
  });
}

export interface ImportOptions {
  matchExisting?: boolean;
  categories: Category[];
  /** Localized ring labels, e.g. { adopt: ["Adopt"], ... } */
  ringLabels: Record<RingId, string[]>;
  statusLabels: Record<ChangeStatus, string[]>;
  /** Items already on the radar — used to keep ids and manual positions stable. */
  existing: RadarItem[];
}

export interface ImportResult {
  items: RadarItem[];
  /** One message per skipped or repaired row, e.g. `Row 3: unknown category "Crypto"`. */
  problems: string[];
  rows: number;
}

function findCategory(raw: string, categories: Category[]): string | null {
  const v = normHeader(raw);
  if (!v) return null;
  const hit = categories.find(
    (c) =>
      normHeader(c.id) === v ||
      normHeader(c.name) === v ||
      slug(c.id) === slug(raw) ||
      slug(c.name) === slug(raw),
  );
  return hit?.id ?? null;
}

function findRing(raw: string, labels: Record<RingId, string[]>): RingId | null {
  const v = normHeader(raw);
  if (!v) return null;
  return (
    RINGS.find((r) => normHeader(r) === v || labels[r].some((l) => normHeader(l) === v)) ?? null
  );
}

function findStatus(raw: string, labels: Record<ChangeStatus, string[]>): ChangeStatus | null {
  const v = normHeader(raw);
  if (!v) return null;
  return (
    STATUSES.find((s) => normHeader(s) === v || labels[s].some((l) => normHeader(l) === v)) ?? null
  );
}

const cell = (row: Record<string, unknown>, col: string | undefined) =>
  col === undefined ? "" : String(row[col] ?? "").trim();

/** Turn parsed sheet rows into radar items, reporting anything that had to be skipped. */
export function rowsToItems(rawRows: Record<string, unknown>[], opts: ImportOptions): ImportResult {
  const headers = mapHeaders(Object.keys(rawRows[0] ?? {}));
  const problems: string[] = [];
  const items: RadarItem[] = [];
  // matchExisting: rows whose id matches an existing technology update it instead of being renamed.
  const taken = new Set(opts.matchExisting ? [] : opts.existing.map((i) => i.id));

  rawRows.forEach((raw, n) => {
    const row = n + 2; // sheet row number (header is row 1)
    const name = cell(raw, headers.name);
    if (!name) {
      problems.push(`Row ${row}: no name — skipped`);
      return;
    }
    const label = name;

    const quadrant = findCategory(cell(raw, headers.quadrant), opts.categories);
    if (!quadrant) {
      problems.push(
        `Row ${row}: unknown category "${cell(raw, headers.quadrant) || "—"}" — skipped`,
      );
      return;
    }

    const ring = findRing(cell(raw, headers.ring), opts.ringLabels);
    if (!ring) {
      problems.push(`Row ${row}: unknown ring "${cell(raw, headers.ring) || "—"}" — skipped`);
      return;
    }

    const statusRaw = cell(raw, headers.status);
    const status = findStatus(statusRaw, opts.statusLabels) ?? "no-change";
    if (statusRaw && !findStatus(statusRaw, opts.statusLabels)) {
      problems.push(`Row ${row}: unknown change "${statusRaw}" — treated as no change`);
    }

    let id = cell(raw, headers.id) || slug(name);
    if (!id) id = `item-${n + 1}`;
    if (taken.has(id)) {
      let i = 2;
      while (taken.has(`${id}-${i}`)) i++;
      problems.push(`Row ${row}: id "${id}" already used — saved as "${id}-${i}"`);
      id = `${id}-${i}`;
    }
    taken.add(id);

    const prev = opts.existing.find((i) => i.id === id);
    const keepPos = prev && prev.quadrant === quadrant && prev.ring === ring;

    const item: RadarItem = {
      id,
      name,
      // Arabic retired: never read from sheets; an updated technology keeps its stored legacy values.
      nameAr: prev?.nameAr ?? "",
      quadrant,
      ring,
      status,
      tags: cell(raw, headers.tags)
        .split(/[,;|]/)
        .map((s) => s.trim())
        .filter(Boolean),
      badge: cell(raw, headers.badge) || undefined,
      badgeAr: prev?.badgeAr,
      description: cell(raw, headers.description),
      descriptionAr: prev?.descriptionAr ?? "",
      rationale: cell(raw, headers.rationale),
      rationaleAr: prev?.rationaleAr ?? "",
      ...Object.fromEntries(
        EXTRA_COLUMNS.map((c) => [c, cell(raw, headers[c]) || prev?.[c] || undefined]),
      ),
      history: prev?.history ?? [],
      pos: keepPos ? prev?.pos : undefined,
    };
    // Over-limit or unsafe fields reject the whole row — nothing is silently truncated.
    const violations = validateItemFields(item);
    if (violations.length) {
      for (const v of violations) problems.push(`Row ${row} (${label}): ${v} — skipped`);
      taken.delete(id);
      return;
    }
    items.push(item);
  });

  return { items, problems, rows: rawRows.length };
}

/** Build the download template: a Radar sheet, the current categories, and a guide. */
export function buildTemplateRows(categories: Category[], current: RadarItem[] = []) {
  const examples = [
    {
      name: "Kubernetes",
      quadrant: categories[0]?.name ?? "Platforms & Infrastructure",
      ring: "adopt",
      status: "no-change",
      tags: "orchestration, containers",
      badge: "Strategic",
      description: "Production container orchestration used by every team.",
      rationale: "Stable, well understood, strong internal expertise.",
      recommendedAlternative: "",
      whenToUse: "Running containerised services in production.",
      whenNotToUse: "Single small apps with no scaling needs.",
      techChampion: "Platform team",
      teamsUsing: "Platform, Payments",
      license: "Apache-2.0",
      securityStatus: "Approved",
      nextReviewDate: "2027-03-31",
      documentationUrl: "https://kubernetes.io/docs/",
      adrUrl: "",
      id: "kubernetes",
    },
    {
      name: "DuckDB",
      quadrant: (categories[categories.length - 1] ?? categories[0])?.name ?? "Data",
      ring: "assess",
      status: "new",
      tags: "analytics, sql",
      badge: "Pilot",
      description: "Embedded analytics engine for local data work.",
      rationale: "Promising for local analytics; needs a pilot.",
      recommendedAlternative: "",
      whenToUse: "",
      whenNotToUse: "",
      techChampion: "",
      teamsUsing: "",
      license: "MIT",
      securityStatus: "",
      nextReviewDate: "",
      documentationUrl: "",
      adrUrl: "",
      id: "duckdb",
    },
  ];
  const guide = [
    {
      en: "Fill the Radar sheet. name is required.",
    },
    {
      en: "quadrant must match a category id or name from the Categories sheet.",
    },
    {
      en: "ring must be adopt, trial, assess or hold .",
    },
    {
      en: "status is optional: new, moved-in, moved-out, no-change (default no-change).",
    },
    {
      en: "tags are separated by commas.",
    },
    {
      en: "badge is the optional fixed label shown next to the quadrant and ring (e.g. Strategic).",
    },
    {
      en: "id is optional; it is generated from the name when left empty.",
    },
    {
      en: "Optional columns (alternative, champion, teams, license, security, nextReviewDate YYYY-MM-DD, links): a blank cell keeps the current value.",
    },
    {
      en: "The Values sheet lists the allowed values today; the Current sheet holds every technology for editing and re-uploading (use Update or Merge).",
    },
    {
      en: "Extra columns are ignored. Do not rename the columns.",
    },
  ];
  const uniq = (xs: (string | undefined)[]) =>
    [
      ...new Set(
        xs
          .flatMap((x) => (x ?? "").split(/[,;|]/))
          .map((x) => x.trim())
          .filter(Boolean),
      ),
    ].sort((a, b) => a.localeCompare(b));
  const lists: [string, string[]][] = [
    ["quadrant", categories.map((c) => c.name)],
    ["ring", RINGS.map((r) => r)],
    ["status", STATUSES.map((st) => st)],
    ["tags", uniq(current.flatMap((i) => i.tags))],
    ["badge", uniq(current.map((i) => i.badge))],
    ["teamsUsing", uniq(current.map((i) => i.teamsUsing))],
    ["techChampion", uniq(current.map((i) => i.techChampion))],
    ["license", uniq(current.map((i) => i.license))],
    ["securityStatus", uniq(current.map((i) => i.securityStatus))],
  ];
  const depth = Math.max(...lists.map(([, v]) => v.length));
  const values = Array.from({ length: depth }, (_, r) =>
    Object.fromEntries(lists.map(([k, v]) => [k, v[r] ?? ""])),
  );
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const currentRows = current.map((i) =>
    Object.fromEntries(
      TEMPLATE_COLUMNS.map((c) => {
        if (c === "quadrant") return [c, catName.get(i.quadrant) ?? i.quadrant];
        if (c === "tags") return [c, i.tags.join(", ")];
        return [c, (i as unknown as Record<string, unknown>)[c] ?? ""];
      }),
    ),
  );
  return { examples, categories, guide, values, currentRows };
}
