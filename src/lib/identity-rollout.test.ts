import { expect, test } from "bun:test";
import { identityRolloutMode } from "./identity-rollout";

test("R03 known absent additive table preserves the pre-rollout credential contract", () => {
  expect(identityRolloutMode(null, { code: "42P01" })).toBe("legacy");
  expect(identityRolloutMode(null, { code: "PGRST205" })).toBe("legacy");
});
test("R03 existing rollout table with missing configuration fails closed", () => {
  expect(identityRolloutMode(null, null)).toBe("unavailable");
});
test("R03 explicit disabled configuration preserves compatibility", () => {
  expect(identityRolloutMode({ execution_enabled: false }, null)).toBe("legacy");
});
test("R03 enabled configuration selects reserved execution", () => {
  expect(identityRolloutMode({ execution_enabled: true }, null)).toBe("reserved");
});
test("R03 configuration outages never fall back to direct Auth writes", () => {
  expect(identityRolloutMode(null, { code: "42501" })).toBe("unavailable");
  expect(identityRolloutMode({ execution_enabled: true }, { code: "NETWORK" })).toBe("unavailable");
});
