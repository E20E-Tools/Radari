import { safeCsvCell } from "./item-field-rules";
// FEAT-001: pure assessment logic — mirrors the SQL math in migration 0026.
export interface AssessmentCriterion {
  key: string;
  nameEn: string;
  /** Legacy stored Arabic name; passed through unchanged on save. */
  nameAr?: string | undefined;
  weight: number;
  sort: number;
  active: boolean;
}

export interface AssessmentScore {
  criterionKey: string;
  score: number; // 1-5
  note: string;
}

export type AssessmentStatus = "draft" | "in_review" | "approved";

export interface TechAssessment {
  id: string;
  itemId: string;
  status: AssessmentStatus;
  assessorId: string;
  rationale: string;
  evidenceLinks: string[];
  nextReviewDate: string | null;
  weightedScore: number | null;
  createdAt: string;
  updatedAt: string;
  scores: AssessmentScore[];
}

export const MIN_SCORE = 1;
export const MAX_SCORE = 5;
export const MAX_EVIDENCE_LINKS = 20;
export const EVIDENCE_STALE_DAYS = 180;

/** Weighted score on a 1-5 scale, rounded to 2 decimals; null when any active criterion is missing. */
export function computeWeightedScore(
  criteria: AssessmentCriterion[],
  scores: AssessmentScore[],
): number | null {
  const active = criteria.filter((c) => c.active);
  if (!active.length) return null;
  let total = 0;
  for (const c of active) {
    const s = scores.find((x) => x.criterionKey === c.key);
    if (!s) return null;
    total += s.score * c.weight;
  }
  return Math.round(total) / 100; // sum(score*weight)/100, 2-decimal safe
}

export function validateScore(score: number): boolean {
  return Number.isInteger(score) && score >= MIN_SCORE && score <= MAX_SCORE;
}

/** Active weights must sum to exactly 100. */
export function validateWeights(criteria: AssessmentCriterion[]): boolean {
  const active = criteria.filter((c) => c.active);
  return active.length > 0 && active.reduce((sum, c) => sum + c.weight, 0) === 100;
}

export function validateEvidenceLinks(links: string[]): boolean {
  return (
    Array.isArray(links) &&
    links.length <= MAX_EVIDENCE_LINKS &&
    links.every((u) => typeof u === "string" && u.startsWith("https://") && u.length <= 500)
  );
}

export type EvidenceWarning =
  "missing_scores" | "no_evidence" | "no_rationale" | "review_overdue" | "review_missing";

/** Warnings surfaced on the scorecard; never blocks reading, only flags gaps. */
export function evidenceWarnings(
  a: Pick<TechAssessment, "scores" | "evidenceLinks" | "rationale" | "nextReviewDate">,
  criteria: AssessmentCriterion[],
  today: string = new Date().toISOString().slice(0, 10),
): EvidenceWarning[] {
  const out: EvidenceWarning[] = [];
  const active = criteria.filter((c) => c.active);
  if (active.some((c) => !a.scores.some((s) => s.criterionKey === c.key)))
    out.push("missing_scores");
  if (!a.evidenceLinks.length) out.push("no_evidence");
  if (a.rationale.trim().length < 3) out.push("no_rationale");
  if (!a.nextReviewDate) out.push("review_missing");
  else if (a.nextReviewDate < today) out.push("review_overdue");
  return out;
}

/** CSV of one assessment's scorecard. Formula-safe cells, UTF-8 BOM for Excel. */
export function assessmentToCsv(
  a: TechAssessment,
  criteria: AssessmentCriterion[],
  itemName: string,
): string {
  const cell = (v: string | number | null) => safeCsvCell(v);
  const rows: (string | number | null)[][] = [
    ["technology", "criterion", "weight_pct", "score_1_5", "note"],
    ...criteria
      .filter((c) => c.active)
      .sort((x, y) => x.sort - y.sort)
      .map((c) => {
        const s = a.scores.find((x) => x.criterionKey === c.key);
        return [itemName, c.key, c.weight, s ? s.score : null, s ? s.note : ""];
      }),
    [itemName, "weighted_total", 100, a.weightedScore, ""],
  ];
  return "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
}
