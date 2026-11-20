import { expect, test } from "bun:test";
import { radarTourSteps } from "./radar-tour";
import type { FeatureFlags } from "./features";
const off = (key: string): FeatureFlags => ({
  [key]: { key, enabled: false, audience: "everyone" },
});
test("guest receives five steps without account actions", () => {
  const steps = radarTourSteps("guest", {});
  expect(steps.length).toBe(5);
  expect(steps.some((s) => s.id === "next")).toBe(false);
});
test("signed-in viewer gets six steps when services are available", () =>
  expect(radarTourSteps("viewer", {}).length).toBe(6));
test("disabled account services omit the final step", () =>
  expect(radarTourSteps("viewer", { ...off("requests"), ...off("ai_assistant") }).length).toBe(5));
test("audience excludes assistant guidance from viewers", () => {
  const flags: FeatureFlags = {
    ai_assistant: { key: "ai_assistant", enabled: true, audience: "admins" },
    ...off("requests"),
  };
  expect(radarTourSteps("viewer", flags).length).toBe(5);
  expect(radarTourSteps("admin", flags).length).toBe(6);
});
test("disabled search services omit search step", () =>
  expect(
    radarTourSteps("guest", { ...off("technologies_list"), ...off("search_palette") }).some(
      (s) => s.id === "search",
    ),
  ).toBe(false));
