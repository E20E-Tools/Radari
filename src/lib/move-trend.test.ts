import { expect, test } from "bun:test";
import { movesPerMonth, movesYearOverYear } from "./move-trend";

const now = new Date("2026-11-28T12:00:00Z");

test("moves per month cover the last months oldest first and ignore older ones", () => {
  const per = movesPerMonth(
    [
      { created_at: "2026-11-02T00:00:00Z" },
      { created_at: "2026-11-20T00:00:00Z" },
      { created_at: "2026-09-10T00:00:00Z" },
      { created_at: "2025-11-30T00:00:00Z" },
    ],
    now,
    3,
  );
  expect(per).toEqual([1, 0, 2]);
});

test("year over year compares the last 365 days with the 365 before", () => {
  expect(
    movesYearOverYear(
      [
        { created_at: "2026-10-01T00:00:00Z" },
        { created_at: "2026-01-01T00:00:00Z" },
        { created_at: "2025-06-01T00:00:00Z" },
        { created_at: "2023-01-01T00:00:00Z" },
      ],
      now,
    ),
  ).toEqual({ current: 2, previous: 1, change: 1 });
});
