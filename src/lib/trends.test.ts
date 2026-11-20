import { expect, test } from "bun:test";
import {
  aggregateTrends,
  ringMoves,
  ringMovesCsv,
  technologyHistory,
  type ChangeEvent,
} from "./trends";
import type { RadarItem } from "./radar-types";
const events: ChangeEvent[] = [
  {
    id: 1,
    item_id: "a",
    created_at: "2025-01-05T00:00:00Z",
    before: null,
    after: { ring: "assess" },
  },
  {
    id: 2,
    item_id: "a",
    created_at: "2025-02-05T00:00:00Z",
    before: { ring: "assess" },
    after: { ring: "trial" },
  },
  {
    id: 3,
    item_id: "b",
    created_at: "2025-03-05T00:00:00Z",
    before: { ring: "hold" },
    after: null,
  },
];
test("reconstruction includes deleted items and undoes creation", () => {
  const result = aggregateTrends(
    [{ id: "a", ring: "trial", quadrant: "tools" } as RadarItem],
    events,
    new Date("2025-03-20"),
  );
  expect(result.monthly.map((r) => [r.month, r.assess, r.trial, r.hold])).toEqual([
    ["2025-01", 1, 0, 1],
    ["2025-02", 0, 1, 1],
    ["2025-03", 0, 1, 0],
  ]);
  expect(result.mostMoved).toEqual([{ id: "a", count: 1 }]);
  expect(result.quadrants[0]!.healthy).toBe(1);
  expect(result.flows).toEqual([{ from: "assess", to: "trial", count: 1 }]);
});
test("moves exclude creates, deletes and non-ring edits; history starts before first move", () => {
  expect(ringMoves(events)).toHaveLength(1);
  expect(technologyHistory("a", events).map((r) => r.ring)).toEqual(["assess", "trial"]);
  expect(technologyHistory("missing", events)).toEqual([]);
});
test("CSV quotes and neutralizes formulas", () => {
  expect(ringMovesCsv([{ ...events[1]!, reason: '=SUM("x")' }])).toContain('"\'=SUM(""x"")"');
});
test("empty history still provides current monthly distribution", () => {
  expect(aggregateTrends([], [], new Date("2025-03-20")).monthly).toEqual([
    { month: "2025-03", adopt: 0, trial: 0, assess: 0, hold: 0 },
  ]);
});
