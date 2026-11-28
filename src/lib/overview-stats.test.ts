import { expect, test } from "bun:test";
import { ringMovesIn, ringsByQuadrant } from "./overview-stats";

const NOW = new Date("2026-11-28T12:00:00Z");

test("counts entries into a ring within 90 days; same-ring notes and older moves are not moves", () => {
  const items = [
    {
      history: [
        { date: "2026-01-10", ring: "assess" as const, note: "added" },
        { date: "2026-10-01", ring: "trial" as const, note: "moved" },
      ],
    },
    {
      history: [
        { date: "2026-11-20", ring: "adopt" as const, note: "added" },
        { date: "2026-11-25", ring: "adopt" as const, note: "note only" },
      ],
    },
    { history: [{ date: "2026-05-01", ring: "hold" as const, note: "old" }] },
    // Unsorted history and a partial date inside the window.
    {
      history: [
        { date: "2026-11", ring: "hold" as const, note: "moved" },
        { date: "2025-12-01", ring: "trial" as const, note: "added" },
      ],
    },
  ];
  expect(ringMovesIn(items, NOW)).toEqual({ adopt: 1, trial: 1, assess: 0, hold: 1 });
});

test("an empty or missing history counts nothing", () => {
  expect(ringMovesIn([{ history: [] }], NOW)).toEqual({ adopt: 0, trial: 0, assess: 0, hold: 0 });
});

test("groups technologies by quadrant in the given order and ignores unknown quadrants", () => {
  const rows = ringsByQuadrant(
    [
      { quadrant: "tools", ring: "adopt" },
      { quadrant: "tools", ring: "hold" },
      { quadrant: "data", ring: "trial" },
      { quadrant: "gone", ring: "adopt" },
    ],
    ["data", "tools", "empty"],
  );
  expect(rows).toEqual([
    { quadrant: "data", total: 1, rings: { adopt: 0, trial: 1, assess: 0, hold: 0 } },
    { quadrant: "tools", total: 2, rings: { adopt: 1, trial: 0, assess: 0, hold: 1 } },
    { quadrant: "empty", total: 0, rings: { adopt: 0, trial: 0, assess: 0, hold: 0 } },
  ]);
});
