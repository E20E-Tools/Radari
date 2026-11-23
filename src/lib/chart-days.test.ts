import { expect, test } from "bun:test";
import { fillDays } from "./chart-days";

test("fills every day of the range with zeros, oldest first", () => {
  const s = fillDays([{ day: "2026-11-22", count: 8 }], 7, new Date("2026-11-22T20:00:00Z"));
  expect(s).toHaveLength(7);
  expect(s[0]).toEqual({ day: "2026-11-16", count: 0 });
  expect(s[6]).toEqual({ day: "2026-11-22", count: 8 });
  expect(s.reduce((a, d) => a + d.count, 0)).toBe(8);
});
