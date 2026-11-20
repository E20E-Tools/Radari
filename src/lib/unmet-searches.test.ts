import { describe, expect, test } from "bun:test";
import {
  isStorableQuery,
  normalizeSearchQuery,
  possibleMatches,
  unmetSearchesCsv,
} from "./unmet-searches";

const items = [
  { id: "k8s", name: "Kubernetes", nameAr: "كوبرنيتس" },
  { id: "pg", name: "PostgreSQL", nameAr: "" },
  { id: "react", name: "React", nameAr: "رياكت" },
  { id: "kafka", name: "Apache Kafka", nameAr: "" },
];

describe("normalizeSearchQuery (mirrors search_query_normalize)", () => {
  test("lower-cases, trims and collapses spaces", () => {
    expect(normalizeSearchQuery("  KuBer   NETES ")).toBe("kuber netes");
  });
  test("folds Arabic letter variants, diacritics and tatweel", () => {
    expect(normalizeSearchQuery("إدارةُ الـبيانات")).toBe("اداره البيانات");
    expect(normalizeSearchQuery("مُستوى")).toBe("مستوي");
  });
  test("caps at 120 characters", () => {
    expect(normalizeSearchQuery("a".repeat(200))).toHaveLength(120);
  });
});

describe("isStorableQuery", () => {
  test("never stores emails or long numbers", () => {
    expect(isStorableQuery("jane@corp.com")).toBe(false);
    expect(isStorableQuery("0551234567")).toBe(false);
    expect(isStorableQuery("٠٥٥١٢٣٤٥٦٧")).toBe(false);
    expect(isStorableQuery("x")).toBe(false);
    expect(isStorableQuery("zig 0.13")).toBe(true);
  });
});

describe("possibleMatches", () => {
  test("curated aliases resolve to the canonical technology", () => {
    expect(possibleMatches("k8s", items).map((m) => m.id)).toEqual(["k8s"]);
    expect(possibleMatches("postgres", items).map((m) => m.id)).toEqual(["pg"]);
  });
  test("misspellings and aliases match by name", () => {
    expect(possibleMatches("kubernets", items)[0]?.id).toBe("k8s");
    expect(possibleMatches("reactjs", items)[0]?.id).toBe("react");
  });
  test("partial product names match", () => {
    expect(possibleMatches("kafka", items)[0]?.id).toBe("kafka");
  });
  test("unrelated text has no match", () => {
    expect(possibleMatches("quantum ledger", items)).toEqual([]);
    expect(possibleMatches("hold", items)).toEqual([]);
  });
});

describe("unmetSearchesCsv", () => {
  test("neutralises spreadsheet formulas", () => {
    const csv = unmetSearchesCsv(
      [{ query: "=cmd()", searches: 3, visitors: 2, lastSearched: "2026-11-01", dismissed: false }],
      () => "",
      ["Query", "Searches", "Visitors", "Last searched", "Possible match"],
    );
    const row = csv.split("\r\n")[1] ?? "";
    expect(row.startsWith("=")).toBe(false);
    expect(row).toContain("'=cmd()");
  });
});
