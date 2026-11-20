import { describe, expect, test } from "bun:test";
import {
  coverage,
  localDate,
  presetRange,
  toCsv,
  trackingStale,
  validRange,
  type Metrics,
} from "./metrics";

describe("date ranges", () => {
  test("local date crosses midnight per time zone", () => {
    const t = new Date("2026-10-14T22:30:00Z");
    expect(localDate(t, "UTC")).toBe("2026-10-14");
    expect(localDate(t, "Asia/Riyadh")).toBe("2026-10-15");
  });
  test("7/30/90 day presets include today", () => {
    const now = new Date("2026-10-15T08:00:00Z");
    expect(presetRange(7, now, "UTC")).toEqual({ from: "2026-10-09", to: "2026-10-15" });
    expect(presetRange(30, now, "UTC").from).toBe("2026-09-16");
    expect(presetRange(90, now, "UTC").from).toBe("2026-07-18");
  });
  test("preset across DST change keeps calendar days", () => {
    expect(presetRange(7, new Date("2026-03-31T12:00:00Z"), "Europe/Berlin")).toEqual({
      from: "2026-03-25",
      to: "2026-03-31",
    });
  });
  test("range validation", () => {
    expect(validRange({ from: "2026-01-02", to: "2026-01-01" })).toBe(false);
    expect(validRange({ from: "2024-01-01", to: "2026-12-31" })).toBe(false);
    expect(validRange({ from: "2026-01-01", to: "2026-01-01" })).toBe(true);
  });
});

const m = (retention: Partial<Metrics["retention"]>) =>
  ({
    retention: {
      daily_since: null,
      hourly_since: null,
      raw_since: null,
      last_event: null,
      ...retention,
    },
  }) as Metrics;
describe("coverage and tracking state", () => {
  test("empty data is none", () =>
    expect(coverage(m({}), { from: "2026-10-01", to: "2026-10-15" })).toBe("none"));
  test("range before hourly data is partial", () =>
    expect(
      coverage(m({ daily_since: "2026-01-01", hourly_since: "2026-09-20T00:00:00Z" }), {
        from: "2026-09-01",
        to: "2026-10-15",
      }),
    ).toBe("partial"));
  test("stale tracking after 2 days", () => {
    const now = new Date("2026-10-15T00:00:00Z");
    expect(trackingStale(null, now)).toBe(true);
    expect(trackingStale("2026-10-12T00:00:00Z", now)).toBe(true);
    expect(trackingStale("2026-10-14T12:00:00Z", now)).toBe(false);
  });
});

test("CSV escapes quotes and neutralises formulas", () => {
  expect(toCsv(["a", "b"], [["=SUM(1)", 'x,"y"']])).toBe('a,b\n"\'=SUM(1)","x,""y"""');
});
