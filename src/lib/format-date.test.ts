import { expect, test } from "bun:test";
import { formatDate, formatDateTime } from "./format-date";

test("formats dates and date-times in one style", () => {
  const d = new Date(2026, 10, 3, 4, 5);
  expect(formatDate(d)).toBe("2026-11-03");
  expect(formatDateTime(d)).toBe("2026-11-03 04:05");
});

test("empty or invalid input shows a dash", () => {
  expect(formatDate(null)).toBe("—");
  expect(formatDateTime("not a date")).toBe("—");
  expect(formatDateTime(undefined)).toBe("—");
});
