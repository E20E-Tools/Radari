import type { RadarItem } from "./radar-types";
import { toCsv } from "./metrics";

export const COMPARE_MIN = 2;
export const COMPARE_MAX = 4;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_\-.]{0,119}$/;

/** Parses ?ids=a,b,c into at most 4 unique, well-formed ids. Unknown ids are dropped when `known` is provided. */
export function parseCompareIds(raw: unknown, known?: ReadonlySet<string>): string[] {
  const parts =
    typeof raw === "string" ? raw.split(",") : Array.isArray(raw) ? raw.map(String) : [];
  const out: string[] = [];
  for (const p of parts) {
    const id = p.trim();
    if (!ID_RE.test(id) || out.includes(id) || (known && !known.has(id))) continue;
    out.push(id);
    if (out.length === COMPARE_MAX) break;
  }
  return out;
}

/** Approved assessment summary (only what the comparison needs). */
export interface CompareAssessment {
  itemId: string;
  weightedScore: number | null;
  scores: Record<string, number>;
  reviewedAt: string | null;
  nextReviewDate: string | null;
}

export type CompareKey =
  | "ring"
  | "section"
  | "description"
  | "tags"
  | "owners"
  | "score"
  | "security"
  | "license"
  | "nextReview"
  | "cost"
  | "risk"
  | "readiness"
  | "lastReview"
  | "whenToUse"
  | "whenNotToUse"
  | "alternative"
  | "sources";
export interface CompareRow {
  key: CompareKey;
  label: [string, string];
  values: (string | null)[];
  links?: (string[] | null)[];
}

interface Ctx {
  authorized: boolean;
  sectionLabel: (id: string) => string;
  ringLabel: (id: string) => string;
  assessments?: Map<string, CompareAssessment> | null;
}

const clean = (v: string | undefined | null) => (v && v.trim() ? v.trim() : null);
const lastHistoryDate = (i: RadarItem) =>
  i.history
    ?.map((h) => h.date)
    .filter(Boolean)
    .sort()
    .at(-1) ?? null;
const scoreText = (n: number | undefined | null, max: number) =>
  n == null || Number.isNaN(n) ? null : `${n} / ${max}`;
const httpsLinks = (...urls: (string | undefined)[]) =>
  urls
    .filter((u): u is string => typeof u === "string" && /^https:\/\/[^\s]+$/i.test(u.trim()))
    .map((u) => u.trim());

/** Builds comparison rows. Missing data stays null — the UI renders "not available", never invented values. */
export function buildCompareRows(items: RadarItem[], ctx: Ctx): CompareRow[] {
  const a = (i: RadarItem) => ctx.assessments?.get(i.id) ?? null;
  const rows: CompareRow[] = [
    {
      key: "ring",
      label: ["Ring", "Ring"],
      values: items.map((i) => clean(ctx.ringLabel(i.ring))),
    },
    {
      key: "section",
      label: ["Section", "Section"],
      values: items.map((i) => clean(ctx.sectionLabel(i.quadrant))),
    },
    {
      key: "description",
      label: ["Description", "Description"],
      values: items.map((i) => clean(i.description)),
    },
    {
      key: "tags",
      label: ["Tags", "Tags"],
      values: items.map((i) => (i.tags?.length ? [...i.tags].sort().join(", ") : null)),
    },
  ];
  if (ctx.authorized) {
    rows.push(
      {
        key: "owners",
        label: ["Owners / teams", "Owners / teams"],
        values: items.map((i) =>
          clean([clean(i.techChampion), clean(i.teamsUsing)].filter(Boolean).join(" · ")),
        ),
      },
      {
        key: "security",
        label: ["Security status", "Security status"],
        values: items.map((i) => clean(i.securityStatus)),
      },
      {
        key: "license",
        label: ["Licence", "Licence"],
        values: items.map((i) => clean(i.license)),
      },
      {
        key: "nextReview",
        label: ["Next review", "Next review"],
        values: items.map((i) => clean(i.nextReviewDate)),
      },
    );
  }
  if (ctx.assessments) {
    rows.push(
      {
        key: "score",
        label: ["Assessment score", "Assessment score"],
        values: items.map((i) => scoreText(a(i)?.weightedScore, 5)),
      },
      {
        key: "cost",
        label: ["Cost factor", "Cost factor"],
        values: items.map((i) => scoreText(a(i)?.scores["cost"], 5)),
      },
      {
        key: "risk",
        label: ["Operational risk", "Operational risk"],
        values: items.map((i) => scoreText(a(i)?.scores["operational_risk"], 5)),
      },
      {
        key: "readiness",
        label: ["Adoption readiness", "Adoption readiness"],
        values: items.map((i) => scoreText(a(i)?.scores["adoption_readiness"], 5)),
      },
    );
  }
  rows.push({
    key: "lastReview",
    label: ["Last review", "Last review"],
    values: items.map((i) => a(i)?.reviewedAt?.slice(0, 10) ?? lastHistoryDate(i)),
  });
  rows.push(
    {
      key: "whenToUse",
      label: ["When to use", "When to use"],
      values: items.map((i) => clean(i.whenToUse)),
    },
    {
      key: "whenNotToUse",
      label: ["When not to use", "When not to use"],
      values: items.map((i) => clean(i.whenNotToUse)),
    },
    {
      key: "alternative",
      label: ["Recommended alternative", "Recommended alternative"],
      values: items.map((i) => clean(i.recommendedAlternative)),
    },
  );
  const links = items.map((i) => {
    const l = httpsLinks(i.documentationUrl, i.adrUrl);
    return l.length ? l : null;
  });
  rows.push({
    key: "sources",
    label: ["Source links", "Source links"],
    values: links.map((l) => (l ? l.join("\n") : null)),
    links,
  });
  return rows;
}

export type CompareGroup = "Decision" | "Facts" | "Guidance" | "Links";
export const COMPARE_GROUPS: CompareGroup[] = ["Decision", "Facts", "Guidance", "Links"];
const GROUP_OF: Record<CompareKey, CompareGroup> = {
  ring: "Decision",
  section: "Decision",
  score: "Decision",
  cost: "Decision",
  risk: "Decision",
  readiness: "Decision",
  lastReview: "Decision",
  nextReview: "Decision",
  description: "Facts",
  tags: "Facts",
  owners: "Facts",
  security: "Facts",
  license: "Facts",
  whenToUse: "Guidance",
  whenNotToUse: "Guidance",
  alternative: "Guidance",
  sources: "Links",
};
/** Groups rows for display in the fixed Decision → Facts → Guidance → Links order; empty groups are dropped. */
export function groupCompareRows(rows: CompareRow[]) {
  return COMPARE_GROUPS.map((group) => ({
    group,
    rows: rows.filter((r) => GROUP_OF[r.key] === group),
  })).filter((g) => g.rows.length);
}

export const rowDiffers = (r: CompareRow) => new Set(r.values.map((v) => v ?? "")).size > 1;
export const differencesOnly = (rows: CompareRow[]) => rows.filter(rowDiffers);

export function compareToCsv(items: RadarItem[], rows: CompareRow[], notAvailable: string): string {
  return toCsv(
    ["Field", ...items.map((i) => i.name)],
    rows.map((r) => [r.label[0], ...r.values.map((v) => v ?? notAvailable)]),
  );
}
