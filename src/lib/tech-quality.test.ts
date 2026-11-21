import { describe, expect, test } from "bun:test";
import { completeness, riskScore, COMPLETENESS_FIELDS } from "./tech-quality";

const today = new Date("2026-11-21T12:00:00Z");

describe("riskScore", () => {
  test("a healthy Adopt technology is low risk", () => {
    const r = riskScore(
      {
        ring: "adopt",
        securityStatus: "Approved",
        nextReviewDate: "2027-05-01",
        license: "Opensource",
      },
      { ownerless: false, dependents: 0, today },
    );
    expect(r).toEqual({ score: 0, level: "low", factors: [] });
  });
  test("Hold + not approved + overdue + no owner is high, with reasons", () => {
    const r = riskScore(
      { ring: "hold", securityStatus: "Not approved", nextReviewDate: "2026-01-01", license: "" },
      { ownerless: true, dependents: 2, today },
    );
    expect(r.level).toBe("high");
    expect(r.score).toBe(96);
    expect(r.factors.map((f) => f.label)).toEqual([
      "On Hold: should be replaced",
      "Security not approved",
      "Review overdue",
      "No owner",
      "2 technologies depend on it",
      "Licence not recorded",
    ]);
  });
  test("score is capped at 100", () => {
    expect(
      riskScore(
        { ring: "hold", securityStatus: "Not approved", nextReviewDate: "2026-01-01" },
        { ownerless: true, dependents: 20, today },
      ).score,
    ).toBe(100);
  });
});

describe("completeness", () => {
  test("lists what is missing", () => {
    const c = completeness({ description: "x", rationale: "y", license: "MIT" });
    expect(c.missing).toHaveLength(COMPLETENESS_FIELDS.length - 3);
    expect(c.percent).toBe(27);
    expect(c.missing).toContain("When to use");
  });
  test("blank text counts as missing", () => {
    expect(completeness({ description: "  " }).missing).toContain("Description");
  });
});
