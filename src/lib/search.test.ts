import { describe, expect, test } from "bun:test";
import {
  csvCell,
  isSafeUrl,
  normalizeText,
  paginate,
  parseSearchParams,
  publicCsv,
  searchItems,
  suggest,
  toPublicRecord,
} from "./search";
import type { RadarItem } from "./radar-types";

const mk = (
  id: string,
  name: string,
  nameAr: string,
  tags: string[] = [],
  description = "",
): RadarItem => ({
  id,
  name,
  nameAr,
  quadrant: "platforms",
  ring: "adopt",
  status: "no-change",
  tags,
  description,
  descriptionAr: "",
  rationale: "",
  rationaleAr: "",
  history: [],
});
const items = [
  mk("k", "Kubernetes", "كوبرنيتس", ["container"]),
  mk("p", "PostgreSQL", "قاعدة البيانات بوستجرس", ["database"]),
  mk("a", "Airflow", "إدارة المهام"),
];

describe("Arabic normalization", () => {
  test("hamza/alef variants fold", () => {
    expect(normalizeText("إدارة")).toBe(normalizeText("ادارة"));
    expect(normalizeText("أمان")).toBe(normalizeText("آمان"));
    expect(normalizeText("مُدِيرٌ")).toBe("مدير");
    expect(normalizeText("مكتبة")).toBe(normalizeText("مكتبه"));
  });
});

describe("search", () => {
  test("synonyms", () => expect(searchItems(items, { q: "k8s" })[0]!.id).toBe("k"));
  test("name ranks above tag", () => {
    const list = [mk("x", "Tools", "", ["docker"]), mk("d", "Docker", "")];
    expect(searchItems(list, { q: "docker" })[0]!.id).toBe("d");
  });
  test("all tokens required", () =>
    expect(searchItems(items, { q: "kubernetes airflow" })).toEqual([]));
  test("suggestions", () => expect(suggest(items, "po")).toContain("PostgreSQL"));
  test("very large result set paginates", () => {
    const many = Array.from({ length: 20_000 }, (_, n) => mk(`i${n}`, `Tech ${n}`, ""));
    const t0 = performance.now();
    const r = searchItems(many, { q: "tech" });
    expect(r.length).toBe(20_000);
    // A guard against quadratic slowdowns, not a benchmark: shared runners and slow laptops took
    // 2.4–3.7 s for 20,000 items, so the bound leaves room while still catching a real regression.
    expect(performance.now() - t0).toBeLessThan(8000);
    const p = paginate(r, 999, 50);
    expect(p.pages).toBe(400);
    expect(p.page).toBe(400);
    expect(p.rows.length).toBe(50);
  });
});

describe("deep links", () => {
  test("bad params dropped", () => {
    const p = parseSearchParams({
      q: "x".repeat(500),
      rings: "adopt,bogus,adopt",
      section: "<script>",
      page: "-3",
    });
    expect(p.q.length).toBe(200);
    expect(p.rings).toEqual(["adopt"]);
    expect(p.section).toBe("all");
    expect(p.page).toBe(1);
  });
});

describe("exports", () => {
  test("formula cells neutralised", () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    // Strict numeric grammar: a plain signed number is data, not a formula.
    expect(csvCell("+1")).toBe("+1");
    expect(csvCell("+1+HYPERLINK(1)")).toBe(`"'+1+HYPERLINK(1)"`);
    expect(csvCell("@SUM")).toBe(`"'@SUM"`);
    expect(csvCell("plain")).toBe("plain");
  });
  test("public record drops private fields", () => {
    const r = toPublicRecord({
      id: "a",
      name: "A",
      securityStatus: "secret",
      techChampion: "bob",
      tags: ["t", 5],
    });
    expect(r["securityStatus"]).toBeUndefined();
    expect(r["techChampion"]).toBeUndefined();
    expect(r["tags"]).toEqual(["t"]);
    expect(publicCsv([r])).toContain("# schema 1.0");
  });
  test("URL validation", () => {
    expect(isSafeUrl("https://x.com/a")).toBe(true);
    expect(isSafeUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeUrl("http://x.com")).toBe(false);
    expect(isSafeUrl("https://u:p@x.com")).toBe(false);
    expect(isSafeUrl("//evil.com")).toBe(false);
    expect(isSafeUrl("/tech/a")).toBe(true);
  });
});
