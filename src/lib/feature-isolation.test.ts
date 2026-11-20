import { describe, expect, test } from "bun:test";
import { FEATURES, affectedBy, isFeatureAllowed, type FeatureFlags } from "./features";

/** Every feature on, for everyone. */
const allOn: FeatureFlags = Object.fromEntries(
  FEATURES.map((f) => [f.key, { key: f.key, enabled: true, audience: "everyone" as const }]),
);

/** Transitive requirements of a feature (both "needs" and "needs one of"). */
function requires(key: string, seen = new Set<string>()): Set<string> {
  const f = FEATURES.find((x) => x.key === key);
  for (const d of [...(f?.dependsOn ?? []), ...(f?.dependsOnAny ?? [])])
    if (!seen.has(d)) {
      seen.add(d);
      requires(d, seen);
    }
  return seen;
}

describe("switching one feature off", () => {
  test.each(FEATURES.filter((f) => !f.core).map((f) => [f.key] as const))(
    "%s affects only features that require it",
    (key) => {
      const off: FeatureFlags = { ...allOn, [key]: { key, enabled: false, audience: "everyone" } };
      const changed = FEATURES.filter(
        (f) => isFeatureAllowed(f.key, allOn, "admin") !== isFeatureAllowed(f.key, off, "admin"),
      ).map((f) => f.key);
      // The page lists exactly these as "Also stops".
      expect(changed.filter((k) => k !== key).sort()).toEqual(affectedBy(key, allOn).sort());
      for (const k of changed) if (k !== key) expect(requires(k).has(key)).toBe(true);
    },
  );

  test("core services can never be switched off", () => {
    for (const f of FEATURES.filter((x) => x.core)) {
      const off: FeatureFlags = {
        ...allOn,
        [f.key]: { key: f.key, enabled: false, audience: "everyone" },
      };
      expect(isFeatureAllowed(f.key, off, "admin")).toBe(true);
    }
  });

  test("every requirement names a real feature and nothing requires itself", () => {
    const keys = new Set(FEATURES.map((f) => f.key));
    for (const f of FEATURES) {
      for (const d of [...(f.dependsOn ?? []), ...(f.dependsOnAny ?? [])])
        expect(keys.has(d)).toBe(true);
      expect(requires(f.key).has(f.key)).toBe(false);
    }
  });
});
