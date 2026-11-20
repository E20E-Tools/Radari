import { expect, test } from "bun:test";
import { EMPTY_REPORT_FILTERS, filterReportItems, selectedReportItems } from "./report-filters";
import { reportTables } from "./report-data";
import { serializeReport, safeSpreadsheetCell } from "./report-serialization";
import type { RadarItem } from "./radar-types";

const base: RadarItem = {
  id: "docker",
  name: "Docker",
  nameAr: "",
  quadrant: "platforms",
  ring: "adopt",
  status: "new",
  tags: ["containers"],
  description: "Container runtime",
  descriptionAr: "",
  rationale: "Stable",
  rationaleAr: "",
  teamsUsing: "Platform; Security",
  license: "Apache-2.0",
  techChampion: "Alex",
  securityStatus: "Approved",
  badge: "Strategic",
  recommendedAlternative: "Podman",
  nextReviewDate: "2026-11-12",
  documentationUrl: "https://example.org",
  history: [{ date: "2026-10-31", ring: "adopt", note: "Reviewed", noteAr: "" }],
};
const other: RadarItem = {
  ...base,
  id: "renovate",
  name: "Renovate",
  quadrant: "tools",
  ring: "trial",
  teamsUsing: "Delivery",
  tags: ["updates"],
  documentationUrl: undefined,
  adrUrl: "https://example.org/adr",
  nextReviewDate: undefined,
};
const items = [base, other];
test("combined classifications filter report data using AND", () => {
  expect(
    filterReportItems(items, {
      ...EMPTY_REPORT_FILTERS,
      quadrant: "platforms",
      ring: "adopt",
      status: "new",
      tag: "containers",
      team: "platform",
      badge: "Strategic",
      techChampion: "Alex",
      license: "Apache-2.0",
      securityStatus: "Approved",
      recommendedAlternative: "Podman",
    }).map((i) => i.id),
  ).toEqual(["docker"]);
  expect(
    filterReportItems(items, { ...EMPTY_REPORT_FILTERS, quadrant: "tools", ring: "adopt" }),
  ).toEqual([]);
});
test("search covers all exported technology fields", () => {
  expect(
    filterReportItems(items, { ...EMPTY_REPORT_FILTERS, query: "delivery" }).map((i) => i.id),
  ).toEqual(["renovate"]);
});
test("inclusive review dates exclude missing review dates", () => {
  expect(
    filterReportItems(items, {
      ...EMPTY_REPORT_FILTERS,
      reviewFrom: "2026-11-12",
      reviewTo: "2026-11-12",
    }).map((i) => i.id),
  ).toEqual(["docker"]);
});
test("history range filters both technologies and history rows", () => {
  const filters = { ...EMPTY_REPORT_FILTERS, historyFrom: "2026-10-31", historyTo: "2026-10-31" };
  const filtered = filterReportItems(
    [
      {
        ...base,
        history: [...base.history, { date: "2026-10-30", ring: "trial", note: "Old", noteAr: "" }],
      },
    ],
    filters,
  );
  expect(reportTables(["timeline"], filtered, [], [], filters)[0]?.rows).toEqual([
    ["2026-10-31", "Docker", "platforms", "adopt", "Reviewed"],
  ]);
});
test("link presence filters independently", () => {
  expect(
    filterReportItems(items, { ...EMPTY_REPORT_FILTERS, documentation: "yes", adr: "no" }).map(
      (i) => i.id,
    ),
  ).toEqual(["docker"]);
  expect(
    filterReportItems(items, { ...EMPTY_REPORT_FILTERS, documentation: "no", adr: "yes" }).map(
      (i) => i.id,
    ),
  ).toEqual(["renovate"]);
});
test("followed-only filters to this account's chosen ids", () => {
  expect(
    filterReportItems(items, { ...EMPTY_REPORT_FILTERS, followedOnly: true }, ["renovate"]).map(
      (i) => i.id,
    ),
  ).toEqual(["renovate"]);
});
test("explicit row selection never bypasses current filters", () => {
  expect(selectedReportItems([base], ["renovate"])).toEqual([]);
  expect(selectedReportItems(items, [])).toEqual([]);
  expect(selectedReportItems(items, null)).toEqual(items);
});
test("selected columns and rows match summary and all serialized formats", () => {
  const tables = reportTables(
    ["technologies", "summary"],
    [base],
    [{ id: "platforms", name: "Platforms", nameAr: "" }],
    [],
    { fields: ["name", "license"] },
  );
  expect(tables[0]?.headers).toEqual(["Name", "License"]);
  expect(tables[0]?.rows).toEqual([["Docker", "Apache-2.0"]]);
  expect(tables[1]?.rows).toEqual([["Platforms", 1, 0, 0, 0, 1]]);
  for (const format of ["csv", "json", "html", "md", "txt"] as const) {
    const content = serializeReport(tables, format, "Radar").content;
    expect(content).toContain("Docker");
    expect(content).not.toContain("Renovate");
    expect(content).not.toContain("Container runtime");
  }
});
test("spreadsheet exports neutralize formulas and HTML escapes executable content", () => {
  expect(safeSpreadsheetCell('=HYPERLINK("bad")')).toBe('\'=HYPERLINK("bad")');
  expect(safeSpreadsheetCell(42)).toBe(42);
  expect(
    serializeReport(
      [{ name: "Data", headers: ["Name"], rows: [["<script>alert(1)</script>"]] }],
      "html",
      "Radar",
    ).content,
  ).toContain("&lt;script&gt;");
});
