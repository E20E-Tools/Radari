import { expect, test } from "bun:test";
import { prepareRingMove } from "./ring-move";
import type { RadarItem } from "./radar-types";
const item = {
  id: "fixture",
  name: "Docker",
  ring: "assess",
  history: [],
  revision: 7,
} as unknown as RadarItem;
test("human can prepare a move without any AI advice", () => {
  const result = prepareRingMove(item, "trial", "Validated in pilot", "2026-11-05");
  expect(result?.item.ring).toBe("trial");
  expect(result?.item.history).toEqual([
    { date: "2026-11-05", ring: "trial", note: "Validated in pilot" },
  ]);
  expect(item.ring).toBe("assess");
  expect(item.history).toEqual([]);
});
test("move cannot omit the required reason", () => {
  expect(prepareRingMove(item, "trial", "", "2026-11-05")).toBeNull();
});
test("same-ring action does not append history", () => {
  expect(prepareRingMove(item, "assess", "No change", "2026-11-05")).toBeNull();
});
