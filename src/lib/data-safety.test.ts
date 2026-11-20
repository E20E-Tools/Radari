import { describe, expect, test } from "bun:test";
import {
  buildBackup,
  checkFileSize,
  checkRowCount,
  cleanText,
  errorReportCsv,
  planImport,
  sanitizeItems,
  verifyBackup,
} from "./data-safety";
import type { Category, RadarItem } from "./radar-types";

const cats: Category[] = [{ id: "tools", name: "Tools", nameAr: "أدوات" }];
const item = (id: string, extra: Partial<RadarItem> = {}) =>
  ({
    id,
    name: id,
    nameAr: id,
    ring: "adopt",
    quadrant: "tools",
    status: "no-change",
    tags: [],
    ...extra,
  }) as RadarItem;

describe("limits before parsing", () => {
  test("huge files and spreadsheets are refused", () => {
    expect(checkFileSize(6 * 1024 * 1024)).not.toBeNull();
    expect(checkFileSize(1024)).toBeNull();
    expect(checkRowCount(2001)).not.toBeNull();
    expect(checkRowCount(2000)).toBeNull();
  });
  test("row limits match the database: 1000 for batches, 2000 for replace", () => {
    expect(checkRowCount(1000, "add")).toBeNull();
    expect(checkRowCount(1001, "add")).not.toBeNull();
    expect(checkRowCount(1001, "update")).not.toBeNull();
    expect(checkRowCount(1001, "merge")).not.toBeNull();
    expect(checkRowCount(1001, "replace")).toBeNull();
    expect(checkRowCount(2001, "replace")).not.toBeNull();
  });
});

describe("malicious cells", () => {
  test("formulas become plain text and control chars are removed", () => {
    expect(cleanText('=HYPERLINK("http://x")').text.startsWith("'=")).toBe(true);
    expect(cleanText("@SUM(A1)").formula).toBe(true);
    expect(cleanText("-5").formula).toBe(false);
    expect(cleanText("a\u0000b").text).toBe("ab");
    const r = sanitizeItems([item("x", { description: "+cmd|' /C calc'!A0" })]);
    expect(r.items[0]!.description.startsWith("'")).toBe(true);
    expect(r.problems.length).toBe(1);
  });
  test("strict numeric grammar: -1+HYPERLINK is caught, real numbers pass", () => {
    expect(cleanText('-1+HYPERLINK("http://x")').formula).toBe(true);
    expect(cleanText("+HYPERLINK(1)").formula).toBe(true);
    expect(cleanText("  =SUM(A1)").formula).toBe(true);
    expect(cleanText("\t=cmd").formula).toBe(true);
    expect(cleanText("-1.5").formula).toBe(false);
    expect(cleanText("1e-3").formula).toBe(false);
  });
  test("optional columns are cleaned too", () => {
    const r = sanitizeItems([item("x", { whenToUse: "=cmd", documentationUrl: "+x" })]);
    expect(r.items[0]!.whenToUse!.startsWith("'")).toBe(true);
    expect(r.items[0]!.documentationUrl!.startsWith("'")).toBe(true);
    expect(r.problems.length).toBe(2);
  });
  test("error report escapes quotes and formulas", () => {
    expect(errorReportCsv(['=bad "x"'])).toBe('#,problem\n1,"\'=bad ""x"""');
  });
});

describe("import modes never delete", () => {
  const cur = [item("a"), item("b")];
  const inc = [item("a", { ring: "hold" }), item("c")];
  test("add-only", () =>
    expect(planImport(cur, inc, "add").upserts.map((i) => i.id)).toEqual(["c"]));
  test("update-matched", () =>
    expect(planImport(cur, inc, "update").upserts.map((i) => i.id)).toEqual(["a"]));
  test("merge", () =>
    expect(planImport(cur, inc, "merge").upserts.map((i) => i.id)).toEqual(["a", "c"]));
});

describe("backups", () => {
  test("malformed JSON is refused", async () => {
    expect((await verifyBackup("{nope")).ok).toBe(false);
  });
  test("round trip verifies; tampering is detected", async () => {
    const b = await buildBackup({ title: "T", titleAr: "T", logo: "" }, cats, [item("a")]);
    expect((await verifyBackup(JSON.stringify(b))).ok).toBe(true);
    const bad = { ...b, items: [item("a", { ring: "hold" })] };
    const r = await verifyBackup(JSON.stringify(bad));
    expect(r.ok).toBe(false);
    const short = { ...b, itemCount: 5 };
    expect((await verifyBackup(JSON.stringify(short))).ok).toBe(false);
  });
  test("legacy version 1 migrates with a warning", async () => {
    const legacy = {
      app: "ea-radar",
      version: 1,
      exportedAt: "2025-01-01",
      settings: { title: "T" },
      categories: cats,
      items: [{ id: "a", name: "a", ring: "adopt", quadrant: "tools" }],
    };
    const r = await verifyBackup(JSON.stringify(legacy));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.warnings.length).toBe(1);
      expect(r.backup.items[0]!.tags).toEqual([]);
      expect(r.backup.items[0]!.status).toBe("no-change");
    }
  });
  test("future versions are refused", async () => {
    expect(
      (
        await verifyBackup(
          JSON.stringify({ app: "ea-radar", version: 9, settings: {}, categories: [], items: [] }),
        )
      ).ok,
    ).toBe(false);
  });
});
