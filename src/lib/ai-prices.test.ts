import { expect, test } from "bun:test";
import { estimateCost } from "./ai-prices";

test("estimates list-price cost and refuses unknown models", () => {
  expect(estimateCost("gpt-6.2-sol", 6000, 8000)).toBeCloseTo(0.092, 6);
  expect(estimateCost("unknown", 1, 1)).toBeNull();
  expect(estimateCost(null, 1, 1)).toBeNull();
});
