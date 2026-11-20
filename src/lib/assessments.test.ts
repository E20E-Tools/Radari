import { describe, expect, test } from "bun:test";
import {
  assessmentToCsv,
  computeWeightedScore,
  evidenceWarnings,
  validateEvidenceLinks,
  validateScore,
  validateWeights,
  type AssessmentCriterion,
  type TechAssessment,
} from "@/lib/assessments";

const criteria: AssessmentCriterion[] = [
  { key: "maturity", nameEn: "Maturity", nameAr: "النضج", weight: 20, sort: 1, active: true },
  {
    key: "security_compliance",
    nameEn: "Security",
    nameAr: "الأمان",
    weight: 20,
    sort: 2,
    active: true,
  },
  {
    key: "architectural_fit",
    nameEn: "Fit",
    nameAr: "الملاءمة",
    weight: 15,
    sort: 3,
    active: true,
  },
  {
    key: "adoption_readiness",
    nameEn: "Adoption",
    nameAr: "التبني",
    weight: 15,
    sort: 4,
    active: true,
  },
  { key: "operational_risk", nameEn: "Risk", nameAr: "المخاطر", weight: 10, sort: 5, active: true },
  { key: "cost", nameEn: "Cost", nameAr: "التكلفة", weight: 10, sort: 6, active: true },
  { key: "business_value", nameEn: "Value", nameAr: "القيمة", weight: 10, sort: 7, active: true },
];

const fullScores = criteria.map((c) => ({ criterionKey: c.key, score: 4, note: "" }));

const baseAssessment: TechAssessment = {
  id: "a1",
  itemId: "istio",
  status: "draft",
  assessorId: "u1",
  rationale: "Solid service mesh with wide adoption.",
  evidenceLinks: ["https://example.com/report"],
  nextReviewDate: "2099-01-01",
  weightedScore: 4,
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
  scores: fullScores,
};

describe("computeWeightedScore", () => {
  test("uniform 4s with default weights give exactly 4.00", () => {
    expect(computeWeightedScore(criteria, fullScores)).toBe(4);
  });

  test("weights change the result: high score on a heavy criterion beats a light one", () => {
    const heavy = criteria.map((c) => ({
      criterionKey: c.key,
      score: c.key === "maturity" ? 5 : 1,
      note: "",
    }));
    const light = criteria.map((c) => ({
      criterionKey: c.key,
      score: c.key === "cost" ? 5 : 1,
      note: "",
    }));
    // heavy: (5*20 + 1*80)/100 = 1.80 ; light: (5*10 + 1*90)/100 = 1.40
    expect(computeWeightedScore(criteria, heavy)).toBe(1.8);
    expect(computeWeightedScore(criteria, light)).toBe(1.4);
  });

  test("rounds to 2 decimals like the SQL round()", () => {
    const scores = criteria.map((c, i) => ({ criterionKey: c.key, score: (i % 5) + 1, note: "" }));
    const v = computeWeightedScore(criteria, scores);
    expect(v).not.toBeNull();
    expect(Math.round(v! * 100) / 100).toBe(v);
  });

  test("returns null when any active criterion is missing a score", () => {
    expect(computeWeightedScore(criteria, fullScores.slice(1))).toBeNull();
  });

  test("inactive criteria are ignored", () => {
    const withInactive = [
      ...criteria,
      { key: "legacy", nameEn: "Legacy", nameAr: "قديم", weight: 50, sort: 8, active: false },
    ];
    expect(computeWeightedScore(withInactive, fullScores)).toBe(4);
  });

  test("returns null with no active criteria", () => {
    expect(computeWeightedScore([], fullScores)).toBeNull();
  });
});

describe("validateScore", () => {
  test("accepts integers 1-5 only", () => {
    for (const n of [1, 2, 3, 4, 5]) expect(validateScore(n)).toBe(true);
    for (const n of [0, 6, -1, 2.5, NaN]) expect(validateScore(n)).toBe(false);
  });
});

describe("validateWeights", () => {
  test("default criteria sum to 100", () => {
    expect(validateWeights(criteria)).toBe(true);
  });

  test("rejects sums other than 100", () => {
    const bad = criteria.map((c) => ({ ...c, weight: c.weight + 1 }));
    expect(validateWeights(bad)).toBe(false);
  });

  test("rejects when every criterion is inactive", () => {
    expect(validateWeights(criteria.map((c) => ({ ...c, active: false })))).toBe(false);
  });

  test("inactive weights do not count toward the sum", () => {
    const adjusted = criteria.map((c, i) => (i === 0 ? { ...c, active: false } : c));
    adjusted[1] = { ...adjusted[1], weight: 40 }; // 40+15+15+10+10+10 = 100
    expect(validateWeights(adjusted)).toBe(true);
  });
});

describe("validateEvidenceLinks", () => {
  test("accepts https links and rejects http, javascript and overlong URLs", () => {
    expect(validateEvidenceLinks(["https://example.com/a"])).toBe(true);
    expect(validateEvidenceLinks(["http://example.com"])).toBe(false);
    expect(validateEvidenceLinks(["javascript:alert(1)"])).toBe(false);
    expect(validateEvidenceLinks([`https://example.com/${"a".repeat(500)}`])).toBe(false);
  });

  test("rejects more than 20 links", () => {
    expect(validateEvidenceLinks(Array.from({ length: 21 }, (_, i) => `https://e.com/${i}`))).toBe(
      false,
    );
  });
});

describe("evidenceWarnings", () => {
  test("complete assessment has no warnings", () => {
    expect(evidenceWarnings(baseAssessment, criteria, "2026-01-02")).toEqual([]);
  });

  test("flags missing scores, evidence, rationale and review date", () => {
    const w = evidenceWarnings(
      { ...baseAssessment, scores: [], evidenceLinks: [], rationale: "", nextReviewDate: null },
      criteria,
      "2026-01-02",
    );
    expect(w).toContain("missing_scores");
    expect(w).toContain("no_evidence");
    expect(w).toContain("no_rationale");
    expect(w).toContain("review_missing");
  });

  test("flags overdue review only when the date is in the past", () => {
    expect(
      evidenceWarnings({ ...baseAssessment, nextReviewDate: "2026-01-01" }, criteria, "2026-01-02"),
    ).toContain("review_overdue");
    expect(
      evidenceWarnings({ ...baseAssessment, nextReviewDate: "2026-01-03" }, criteria, "2026-01-02"),
    ).toEqual([]);
  });
});

describe("assessmentToCsv", () => {
  test("includes one row per active criterion plus a weighted total row", () => {
    const csv = assessmentToCsv(baseAssessment, criteria, "Istio");
    const lines = csv.trim().split("\r\n");
    expect(lines.length).toBe(1 + 7 + 1);
    expect(lines[0]).toBe("technology,criterion,weight_pct,score_1_5,note");
    expect(lines.at(-1)).toContain("weighted_total");
  });

  test("escapes formula-leading cells and commas", () => {
    const a = {
      ...baseAssessment,
      scores: [{ criterionKey: "maturity", score: 5, note: "=cmd|' /C" }],
    };
    const csv = assessmentToCsv(a, criteria, "Weird, Name");
    expect(csv).toContain('"Weird, Name"');
    expect(csv).toContain("'=cmd");
    expect(csv).not.toContain("\n=");
  });

  test("missing scores render as empty cells, never invented numbers", () => {
    const csv = assessmentToCsv({ ...baseAssessment, scores: [] }, criteria, "Istio");
    expect(csv).toContain("maturity,20,,");
  });
});
