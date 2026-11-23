import { describe, expect, test } from "bun:test";
import { prepareRingMove, suggestMoveReason } from "./ring-move";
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

describe("suggestMoveReason", () => {
  test("first sentence of the rationale", () => {
    expect(suggestMoveReason("  Widely used in our platform.  Second point. ")).toBe(
      "Widely used in our platform.",
    );
  });
  test("no sentence end: whole text, capped at 300", () => {
    expect(suggestMoveReason("Proven at scale")).toBe("Proven at scale");
    const long = "x".repeat(400);
    expect(suggestMoveReason(long)?.length).toBe(300);
  });
  test("too short or missing", () => {
    expect(suggestMoveReason("ok")).toBeNull();
    expect(suggestMoveReason(undefined)).toBeNull();
  });
});
