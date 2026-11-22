import { describe, expect, test } from "bun:test";
import { matchFixes, quarterRange, sunsetDate, type TextFix } from "./ai-work";

const items = [
  { id: "k8s", name: "Kubernetes", fields: { description: "tbd", rationale: "Proven." } },
  { id: "tf", name: "Terraform", fields: { description: "Infrastructure as code." } },
];
const relations = [{ itemId: "k8s", targetId: "tf", note: "testgjgj" }];
const fix = (f: Partial<TextFix>): TextFix => ({
  technology: "Kubernetes",
  field: "description",
  relatedTo: "",
  current: "tbd",
  suggested: "Container orchestration platform.",
  reason: "Placeholder",
  ...f,
});

describe("text clean-up keeps only fixes that match what is stored", () => {
  test("a field fix whose current text matches is kept with the item id", () => {
    expect(matchFixes([fix({})], items, relations)).toEqual([
      { ...fix({}), itemId: "k8s", relatedId: null },
    ]);
  });
  test("a relation note fix is matched to the related technology", () => {
    const r = matchFixes(
      [fix({ field: "relationNote", relatedTo: "terraform", current: "testgjgj" })],
      items,
      relations,
    );
    expect(r[0]).toMatchObject({ itemId: "k8s", relatedId: "tf" });
  });
  test("invented problems, unknown names, no-op and duplicate fixes are dropped", () => {
    expect(
      matchFixes(
        [
          fix({ current: "something else" }),
          fix({ technology: "Nomad" }),
          fix({ suggested: " tbd " }),
          fix({ field: "relationNote", relatedTo: "Terraform", current: "other" }),
          fix({
            field: "relationNote",
            relatedTo: "Terraform",
            current: "testgjgj",
            suggested: "x".repeat(281),
          }),
          fix({}),
          fix({}),
        ],
        items,
        relations,
      ),
    ).toHaveLength(1);
  });
});

describe("report periods", () => {
  test("current and previous calendar quarter, across a year boundary", () => {
    expect(quarterRange(new Date("2026-11-22T10:00:00Z"), "current")).toEqual({
      since: "2026-10-01",
      until: "2027-01-01",
      label: "Q4 2026",
    });
    expect(quarterRange(new Date("2026-02-10T10:00:00Z"), "previous")).toEqual({
      since: "2025-10-01",
      until: "2026-01-01",
      label: "Q4 2025",
    });
  });
  test("retirement date is clamped to 3-36 months", () => {
    const from = new Date("2026-11-22T00:00:00Z");
    expect(sunsetDate(12, from)).toBe("2027-11-01");
    expect(sunsetDate(1, from)).toBe("2027-02-01");
    expect(sunsetDate(100, from)).toBe("2029-11-01");
    expect(sunsetDate(Number.NaN, from)).toBe("2027-11-01");
  });
});
