import { expect, test } from "bun:test";
import {
  DEFAULT_REPORTS_VIEWS,
  heatmapWeeks,
  parseReportsViews,
  quarterMoves,
  sparkPoints,
} from "./reports-views";

test("stored views parse with safe defaults", () => {
  expect(parseReportsViews(null)).toEqual(DEFAULT_REPORTS_VIEWS);
  expect(parseReportsViews({ figures: "x", quarterCompare: 1 })).toEqual(DEFAULT_REPORTS_VIEWS);
  expect(
    parseReportsViews({ figures: "trend", daily: "heatmap", mix: "waffle", quarterCompare: true }),
  ).toEqual({ figures: "trend", daily: "heatmap", mix: "waffle", quarterCompare: true });
});

test("sparkline points span the box; equal values sit in the middle", () => {
  expect(sparkPoints([0, 5, 10], 100, 20)).toBe("0,20 50,10 100,0");
  expect(sparkPoints([3, 3], 10, 20)).toBe("0,10 10,10");
  expect(sparkPoints([])).toBe("");
});

test("heatmap lines days up in Sunday-first weeks with levels 0-4", () => {
  // 2026-11-25 is a Wednesday.
  const { weeks, max } = heatmapWeeks([
    { day: "2026-11-25", total: 0 },
    { day: "2026-11-26", total: 2 },
    { day: "2026-11-27", total: 8 },
    { day: "2026-11-28", total: 5 },
    { day: "2026-11-29", total: 1 },
  ]);
  expect(max).toBe(8);
  expect(weeks).toHaveLength(2);
  expect(weeks[0]?.slice(0, 3)).toEqual([null, null, null]);
  expect(weeks[0]?.slice(3).map((d) => d?.level)).toEqual([0, 1, 4, 3]);
  expect(weeks[1]?.map((d) => d?.day)).toEqual(["2026-11-29"]);
});

test("quarter moves count first entries and ring changes per quadrant", () => {
  const now = new Date("2026-11-28T12:00:00Z"); // Q4 starts 2026-10-01, Q3 2026-07-01
  const rows = quarterMoves(
    [
      {
        quadrant: "tools",
        history: [
          { date: "2026-08-01", ring: "assess" },
          { date: "2026-10-05", ring: "trial" },
        ],
      },
      {
        quadrant: "tools",
        history: [
          { date: "2026-11-01", ring: "adopt" },
          { date: "2026-11-20", ring: "adopt" },
        ],
      },
      { quadrant: "data", history: [{ date: "2026-03-01", ring: "hold" }] },
      { quadrant: "gone", history: [{ date: "2026-11-01", ring: "adopt" }] },
    ],
    ["tools", "data"],
    now,
  );
  expect(rows).toEqual([
    { quadrant: "tools", current: 2, previous: 1 },
    { quadrant: "data", current: 0, previous: 0 },
  ]);
});
