import { expect, test } from "bun:test";
import { historyPeriodRange, historyWeeks, monthDays } from "./history-period";

test("year selection ends on December 31", () => {
  expect(historyPeriodRange({ year: 2025, month: null, week: null }, "2026-11-05")).toEqual({
    start: "2025-01-01",
    end: "2025-12-31",
  });
});
test("month selection uses its actual final day", () => {
  expect(historyPeriodRange({ year: 2025, month: 4, week: null }, "2026-11-05").end).toBe(
    "2025-04-30",
  );
});
test("weeks are seven-day buckets within the selected month", () => {
  expect(historyPeriodRange({ year: 2025, month: 3, week: 2 }, "2026-11-05")).toEqual({
    start: "2025-03-08",
    end: "2025-03-14",
  });
});
test("last week never spills into the next month", () => {
  expect(historyPeriodRange({ year: 2025, month: 3, week: 5 }, "2026-11-05")).toEqual({
    start: "2025-03-29",
    end: "2025-03-31",
  });
});
test("leap February includes day 29 only in its fifth week", () => {
  expect(historyWeeks(2024, 2, "2026-11-05").at(-1)).toEqual({ value: 5, start: 29, end: 29 });
  expect(monthDays(2025, 2)).toBe(28);
  expect(historyWeeks(2025, 2, "2026-11-05")).toHaveLength(4);
});
test("current period is capped at today and future weeks are omitted", () => {
  expect(historyPeriodRange({ year: 2026, month: 11, week: 1 }, "2026-11-05").end).toBe(
    "2026-11-05",
  );
  expect(historyWeeks(2026, 11, "2026-11-05")).toEqual([{ value: 1, start: 1, end: 7 }]);
});
