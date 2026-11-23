import { describe, expect, test } from "bun:test";
import { historyDay } from "./history-date";
import { buildJourney } from "./tech-journey";
import { historyYears } from "./history-period";
import { snapshotAt } from "./snapshot";
import type { RadarItem } from "./radar-types";

// Live data mixes month-only dates from the first import with full dates from later moves.
const mixed = [
  { date: "2024-06", ring: "assess" as const, note: "Imported" },
  { date: "2025-03-15", ring: "trial" as const, note: "Pilot started" },
];

describe("movement history date shapes", () => {
  test("historyDay normalizes both shapes and rejects the rest", () => {
    expect(historyDay("2024-06")).toBe("2024-06-01");
    expect(historyDay("2025-03-15")).toBe("2025-03-15");
    expect(historyDay("2025-03-15T10:00:00Z")).toBe("2025-03-15");
    expect(historyDay("2025-02-30")).toBeNull();
    expect(historyDay("March 2025")).toBeNull();
    expect(historyDay(undefined)).toBeNull();
  });
  test("journey keeps month-only entries", () => {
    const stages = buildJourney(mixed, [], "trial", "2025-11-01");
    expect(stages.map((s) => [s.ring, s.from])).toEqual([
      ["assess", "2024-06-01"],
      ["trial", "2025-03-15"],
    ]);
  });
  test("history years include month-only entries", () => {
    const item = { history: mixed } as unknown as RadarItem;
    expect(historyYears([item], "2025-11-01")).toEqual([2025, 2024]);
  });
  test("snapshot reads both shapes", () => {
    const item = { id: "x", ring: "trial", history: mixed } as unknown as RadarItem;
    const at = (d: string) => snapshotAt([item], d).find((i) => i.id === "x")?.ring ?? null;
    expect(at("2024-07-01")).toBe("assess");
    expect(at("2025-04-01")).toBe("trial");
    expect(at("2024-05-31")).toBeNull();
  });
});
