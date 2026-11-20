import { FEATURES, isFeatureAllowed, type FeatureFlags, type FeatureRole } from "./features";

export const IMPACT_ROLES: FeatureRole[] = ["guest", "viewer", "editor", "admin"];
export interface FeatureImpact {
  key: string;
  lost: FeatureRole[];
  gained: FeatureRole[];
}

/** Actual availability diff, including recursive dependencies, alternatives and audiences. */
export function featureImpact(before: FeatureFlags, after: FeatureFlags): FeatureImpact[] {
  return FEATURES.flatMap((f) => {
    const lost = IMPACT_ROLES.filter(
      (role) => isFeatureAllowed(f.key, before, role) && !isFeatureAllowed(f.key, after, role),
    );
    const gained = IMPACT_ROLES.filter(
      (role) => !isFeatureAllowed(f.key, before, role) && isFeatureAllowed(f.key, after, role),
    );
    return lost.length || gained.length ? [{ key: f.key, lost, gained }] : [];
  });
}

export function dependsOnFeature(key: string, prerequisite: string, seen: string[] = []): boolean {
  if (seen.includes(key)) return false;
  const def = FEATURES.find((f) => f.key === key);
  const parents = [...(def?.dependsOn ?? []), ...(def?.dependsOnAny ?? [])];
  return parents.some(
    (p) => p === prerequisite || dependsOnFeature(p, prerequisite, [...seen, key]),
  );
}
