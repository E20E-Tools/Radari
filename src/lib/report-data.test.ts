import { expect, test } from "bun:test";
import { reportTables } from "./report-data";

test("export includes only selected data sections", () => {
  const tables = reportTables(
    ["activity"],
    [],
    [],
    [{ created_at: "2026-10-12", email: null, action: "sign_in", target: null, details: null }],
  );
  expect(tables.map((t) => t.name)).toEqual(["Admin activity"]);
  expect(tables[0]?.rows.length).toBe(1);
});
test("empty report selection exports no data", () => {
  expect(reportTables([], [], [], [])).toEqual([]);
});
