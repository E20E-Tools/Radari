import { describe, expect, it } from "vitest";
import { FEATURES, isFeatureAllowed, type FeatureFlags } from "./features";
import { dependsOnFeature, featureImpact, IMPACT_ROLES } from "./feature-impact";

const allOn: FeatureFlags = Object.fromEntries(
  FEATURES.map((f) => [f.key, { key: f.key, enabled: true, audience: "everyone" }]),
);
describe("independent feature availability", () => {
  for (const feature of FEATURES.filter((f) => !f.core)) {
    it(`turning off ${feature.key} leaves unrelated features available for every audience`, () => {
      const after: FeatureFlags = {
        ...allOn,
        [feature.key]: { key: feature.key, enabled: false, audience: "everyone" },
      };
      expect(isFeatureAllowed(feature.key, after, "admin")).toBe(false);
      for (const other of FEATURES.filter(
        (f) => f.key !== feature.key && !dependsOnFeature(f.key, feature.key),
      )) {
        for (const role of IMPACT_ROLES)
          expect(isFeatureAllowed(other.key, after, role), `${other.key}/${role}`).toBe(true);
      }
      expect(allOn[feature.key]?.enabled).toBe(true);
    });
  }
  it("AI shutdown impact includes the monthly email grandchild", () => {
    const impact = featureImpact(allOn, {
      ...allOn,
      ai: { key: "ai", enabled: false, audience: "everyone" },
    });
    expect(impact.find((f) => f.key === "ai_suggest_email")?.lost).toEqual(IMPACT_ROLES);
    expect(impact.some((f) => f.key === "radar_home")).toBe(false);
  });
  it("alternative API-key dependency does not falsely report lost access", () => {
    expect(
      featureImpact(allOn, {
        ...allOn,
        public_api: { key: "public_api", enabled: false, audience: "everyone" },
      }).some((f) => f.key === "api_keys"),
    ).toBe(false);
  });
  it("audience changes affect children without altering their stored switches", () => {
    const after: FeatureFlags = { ...allOn, ai: { key: "ai", enabled: true, audience: "admins" } };
    expect(featureImpact(allOn, after).find((f) => f.key === "ai_suggest_email")?.lost).toEqual([
      "guest",
      "viewer",
      "editor",
    ]);
    expect(after.ai_suggest_email).toEqual(allOn.ai_suggest_email);
  });
});
