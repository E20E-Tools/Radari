import { describe, expect, test } from "bun:test";
import {
  countTeamsText,
  daysBetween,
  HEALTH_WEIGHTS,
  healthInputFor,
  healthScore,
  sortHealthRows,
  type HealthInput,
} from "./health-score";

const TODAY = "2026-11-26";
const full: HealthInput = {
  nextReviewDate: "2027-03-01",
  ownerNamed: true,
  securityStatus: "Approved",
  teamCount: 4,
  documentationUrl: "https://docs.example.com/x",
  endOfSupport: "2028-01-01",
};
const factor = (input: HealthInput, key: string) =>
  healthScore(input, TODAY).factors.find((f) => f.key === key)!;

describe("healthScore", () => {
  test("weights add up to 100", () => {
    expect(Object.values(HEALTH_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });
  test("everything in order scores 100 and is good", () => {
    const h = healthScore(full, TODAY);
    expect(h.score).toBe(100);
    expect(h.band).toBe("good");
    expect(h.factors.map((f) => f.key)).toEqual([
      "review",
      "owner",
      "security",
      "teams",
      "docs",
      "support",
    ]);
  });
  test("nothing recorded scores 0 and is poor", () => {
    const h = healthScore({ ownerNamed: false, teamCount: 0 }, TODAY);
    expect(h.score).toBe(0);
    expect(h.band).toBe("poor");
  });
  test("a missing end-of-support date is not counted and the rest still reach 100", () => {
    const h = healthScore({ ...full, endOfSupport: null }, TODAY);
    expect(h.score).toBe(100);
    const s = h.factors.find((f) => f.key === "support")!;
    expect(s.share).toBeNull();
    expect(s.points).toBe(0);
    expect(s.detail).toContain("not counted");
  });
  test("with no end-of-support date, a missing owner costs 20 of 90", () => {
    expect(healthScore({ ...full, endOfSupport: null, ownerNamed: false }, TODAY).score).toBe(78);
  });
  test("review: future full, ≤90 days overdue half, longer or missing none", () => {
    expect(factor(full, "review").share).toBe(1);
    expect(factor({ ...full, nextReviewDate: "2026-11-26" }, "review").share).toBe(1);
    expect(factor({ ...full, nextReviewDate: "2026-09-01" }, "review").share).toBe(0.5);
    expect(factor({ ...full, nextReviewDate: "2026-08-28" }, "review").share).toBe(0.5); // 90 days
    expect(factor({ ...full, nextReviewDate: "2026-08-27" }, "review").share).toBe(0); // 91 days
    expect(factor({ ...full, nextReviewDate: "" }, "review").share).toBe(0);
    expect(factor({ ...full, nextReviewDate: "not a date" }, "review").detail).toBe(
      "No review date",
    );
    expect(factor({ ...full, nextReviewDate: "2027-01" }, "review").share).toBe(1);
  });
  test("security: approved full, pending half, not approved or blank none", () => {
    expect(factor({ ...full, securityStatus: "Pending review" }, "security").share).toBe(0.5);
    expect(factor({ ...full, securityStatus: "Not approved" }, "security").share).toBe(0);
    expect(factor({ ...full, securityStatus: "  " }, "security").detail).toBe("Not recorded");
  });
  test("teams: 0, 1, 2, 3+", () => {
    expect([0, 1, 2, 3, 9].map((n) => factor({ ...full, teamCount: n }, "teams").share)).toEqual([
      0, 0.5, 0.75, 1, 1,
    ]);
  });
  test("documentation needs an https link", () => {
    expect(factor({ ...full, documentationUrl: "http://x.example" }, "docs").share).toBe(0);
    expect(factor({ ...full, documentationUrl: "javascript:alert(1)" }, "docs").share).toBe(0);
  });
  test("end of support: far full, within 180 days half, past none", () => {
    expect(factor({ ...full, endOfSupport: "2027-03-01" }, "support").share).toBe(0.5);
    expect(factor({ ...full, endOfSupport: "2026-01-01" }, "support").share).toBe(0);
  });
  test("bands: 80 good, 50 fair, below 50 poor", () => {
    // Review missing (-25) and docs missing (-10): 65 → fair.
    const h = healthScore({ ...full, nextReviewDate: null, documentationUrl: "" }, TODAY);
    expect(h.score).toBe(65);
    expect(h.band).toBe("fair");
  });
  test("breakdown points add up to the score", () => {
    const h = healthScore({ ...full, teamCount: 1, securityStatus: "Pending" }, TODAY);
    const sum = h.factors.reduce((s, f) => s + f.points, 0);
    expect(Math.abs(sum - h.score)).toBeLessThan(1);
  });
});

describe("helpers", () => {
  test("daysBetween handles month-only dates and rejects impossible ones", () => {
    expect(daysBetween("2026-11-26", "2026-12-01")).toBe(5);
    expect(daysBetween("2026-11-26", "2026-12")).toBe(5);
    expect(daysBetween("2026-11-26", "2026-02-31")).toBeNull();
  });
  test("countTeamsText splits on commas, semicolons and lines and ignores repeats", () => {
    expect(countTeamsText("Payments, Data; payments\nWeb, ")).toBe(3);
    expect(countTeamsText(undefined)).toBe(0);
  });
  test("healthInputFor prefers recorded team usage and accepts a stewardship owner", () => {
    const item = { id: "a", name: "A", teamsUsing: "X, Y", techChampion: "" } as never;
    expect(healthInputFor(item).teamCount).toBe(2);
    expect(healthInputFor(item, { usageTeams: 5 }).teamCount).toBe(5);
    expect(healthInputFor(item).ownerNamed).toBe(false);
    expect(healthInputFor(item, { stewardOwner: true }).ownerNamed).toBe(true);
  });
  test("sortHealthRows sorts by score with a stable name tie-break", () => {
    const row = (id: string, score: number) =>
      ({ item: { id, name: id.toUpperCase() }, health: { score } }) as never;
    const rows = [row("b", 50), row("a", 50), row("c", 90)];
    expect(sortHealthRows(rows, "score", "asc").map((r) => r.item.id)).toEqual(["a", "b", "c"]);
    expect(sortHealthRows(rows, "score", "desc").map((r) => r.item.id)).toEqual(["c", "a", "b"]);
    expect(sortHealthRows(rows, "name", "desc").map((r) => r.item.id)).toEqual(["c", "b", "a"]);
  });
});
