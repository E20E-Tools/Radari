import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  GOVCOM_LAYOUTS,
  TECH_PAGE_LAYOUTS,
  parseGovcomLayout,
  parseTechPageLayout,
} from "./page-layouts";
import { DETAIL_STYLE_IDS } from "./detail-style";

test("unknown or missing layouts fall back to Classic", () => {
  expect(parseTechPageLayout("brief")).toBe("brief");
  expect(parseTechPageLayout("nope")).toBe("classic");
  expect(parseTechPageLayout(undefined)).toBe("classic");
  expect(parseGovcomLayout("boardroom")).toBe("boardroom");
  expect(parseGovcomLayout(3)).toBe("classic");
});

test("the public settings projection allows exactly the layouts the app offers", () => {
  const sql = readFileSync("drizzle/migrations/0138_page_layouts_public.sql", "utf8");
  const list = (key: string) =>
    sql
      .match(new RegExp(`'${key}' IN \\(([^)]*)\\)`))![1]!
      .split(",")
      .map((s) => s.trim().replace(/'/g, ""));
  expect(list("techPageLayout")).toEqual([...TECH_PAGE_LAYOUTS]);
  expect(list("govcomLayout")).toEqual([...GOVCOM_LAYOUTS]);
  expect(list("detailStyle")).toEqual([...DETAIL_STYLE_IDS]);
});
