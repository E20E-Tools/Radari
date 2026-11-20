import { describe, expect, test } from "bun:test";
import { filterHoldReport, holdReportSummary, type HoldReportRow } from "./hold-report";

const rows: HoldReportRow[] = [
  {
    kind: "hold_usage",
    item_id: "a",
    item_name: "Angular JS",
    ring: "hold",
    quadrant: "languages",
    team_name: "Payments",
    status: "using",
    since: "2025-01-01",
  },
  {
    kind: "hold_usage",
    item_id: "a",
    item_name: "Angular JS",
    ring: "hold",
    quadrant: "languages",
    team_name: "Search",
    status: "retiring",
    since: null,
  },
  {
    kind: "assess_no_review",
    item_id: "b",
    item_name: "Bun",
    ring: "assess",
    quadrant: "tools",
    team_name: null,
    status: null,
    since: null,
  },
];

describe("hold report filters", () => {
  test("kind filter", () =>
    expect(filterHoldReport(rows, { kinds: ["assess_no_review"] }).map((r) => r.item_id)).toEqual([
      "b",
    ]));
  test("team filter excludes assess rows", () =>
    expect(filterHoldReport(rows, { teams: ["Search"] })).toHaveLength(1));
  test("status filter", () =>
    expect(filterHoldReport(rows, { statuses: ["using"] })[0].team_name).toBe("Payments"));
  test("quadrant + query", () => {
    expect(filterHoldReport(rows, { quadrants: ["tools"] })).toHaveLength(1);
    expect(filterHoldReport(rows, { query: "payments" })).toHaveLength(1);
  });
  test("summary counts", () =>
    expect(holdReportSummary(rows)).toEqual({
      holdItems: 1,
      teamsOnHold: 2,
      assessWithoutReview: 1,
    }));
});
