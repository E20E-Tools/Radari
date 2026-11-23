import { describe, expect, it } from "bun:test";
import {
  buildCompareRows,
  compareToCsv,
  differencesOnly,
  parseCompareIds,
  type CompareAssessment,
} from "./compare";
import type { RadarItem } from "./radar-types";

const item = (id: string, over: Partial<RadarItem> = {}): RadarItem =>
  ({
    id,
    name: id.toUpperCase(),
    nameAr: `ع-${id}`,
    quadrant: "platforms",
    ring: "adopt",
    status: "no-change",
    tags: ["cloud"],
    description: `${id} desc`,
    descriptionAr: `وصف ${id}`,
    rationale: "",
    rationaleAr: "",
    history: [],
    ...over,
  }) as RadarItem;
const ctx = {
  authorized: false,
  sectionLabel: (s: string) => s,
  ringLabel: (r: string) => r,
};

describe("share links", () => {
  it("keeps 2–4 unique well-formed ids and drops unknown ones", () => {
    expect(parseCompareIds("a,b,a,c,d,e")).toEqual(["a", "b", "c", "d"]);
    expect(parseCompareIds("a,<script>,b")).toEqual(["a", "b"]);
    expect(parseCompareIds("a,ghost,b", new Set(["a", "b"]))).toEqual(["a", "b"]);
    expect(parseCompareIds(undefined)).toEqual([]);
  });
});

describe("permissions", () => {
  const secret = item("x", {
    securityStatus: "Pen-test failed",
    techChampion: "Sara",
    teamsUsing: "Payments",
    license: "Commercial",
    nextReviewDate: "2027-01-15",
  });
  it("visitors never get owner or security rows", () => {
    const keys = buildCompareRows([secret, item("y")], ctx).map((r) => r.key);
    expect(keys).not.toContain("security");
    expect(keys).not.toContain("owners");
    expect(keys).not.toContain("score");
    expect(keys).not.toContain("license");
    expect(keys).not.toContain("nextReview");
  });
  it("signed-in role holders see them", () => {
    const rows = buildCompareRows([secret, item("y")], { ...ctx, authorized: true });
    expect(rows.find((r) => r.key === "security")?.values).toEqual(["Pen-test failed", null]);
    expect(rows.find((r) => r.key === "owners")?.values).toEqual(["Sara · Payments", null]);
    expect(rows.find((r) => r.key === "license")?.values).toEqual(["Commercial", null]);
    expect(rows.find((r) => r.key === "nextReview")?.values).toEqual(["2027-01-15", null]);
  });
});

describe("missing data", () => {
  it("returns null (not available) instead of inventing values", () => {
    const rows = buildCompareRows([item("a", { tags: [] }), item("b")], {
      ...ctx,
      authorized: true,
      assessments: new Map(),
    });
    expect(rows.find((r) => r.key === "tags")?.values).toEqual([null, "cloud"]);
    expect(rows.find((r) => r.key === "score")?.values).toEqual([null, null]);
    expect(rows.find((r) => r.key === "lastReview")?.values).toEqual([null, null]);
    expect(rows.find((r) => r.key === "sources")?.values).toEqual([null, null]);
  });
  it("uses approved assessment scores and only https source links", () => {
    const a: CompareAssessment = {
      itemId: "a",
      weightedScore: 3.85,
      scores: { cost: 4, operational_risk: 2, adoption_readiness: 5 },
      reviewedAt: "2026-09-01T10:00:00Z",
      nextReviewDate: null,
    };
    const rows = buildCompareRows(
      [
        item("a", { documentationUrl: "https://docs.example.com", adrUrl: "javascript:alert(1)" }),
        item("b"),
      ],
      { ...ctx, authorized: true, assessments: new Map([["a", a]]) },
    );
    expect(rows.find((r) => r.key === "score")?.values[0]).toBe("3.85 / 5");
    expect(rows.find((r) => r.key === "risk")?.values[0]).toBe("2 / 5");
    expect(rows.find((r) => r.key === "lastReview")?.values[0]).toBe("2026-09-01");
    expect(rows.find((r) => r.key === "sources")?.links?.[0]).toEqual(["https://docs.example.com"]);
  });
});

describe("differences only and CSV", () => {
  it("hides rows where every technology has the same value", () => {
    const keys = differencesOnly(buildCompareRows([item("a"), item("b")], ctx)).map((r) => r.key);
    expect(keys).toEqual(["description"]);
  });
  it("CSV neutralises formula cells and marks missing values", () => {
    const csv = compareToCsv(
      [item("a", { description: "=HYPERLINK(1)" }), item("b")],
      buildCompareRows([item("a", { description: "=HYPERLINK(1)" }), item("b", { tags: [] })], ctx),
      "Not available",
    );
    expect(csv).toContain("'=HYPERLINK(1)");
    expect(csv).toContain("Not available");
  });
});
