import { createContext, useContext } from "react";
import {
  featureForPath,
  featureState,
  isFeatureAllowed,
  type FeatureFlags,
  type FeatureRole,
} from "./features";

export const FeatureContext = createContext<{
  flags: FeatureFlags;
  role: FeatureRole;
  ready: boolean;
  /** True when the last flag read failed (e.g. an expired session); routes then wait instead of redirecting. */
  loadFailed?: boolean;
  refresh: () => Promise<void>;
  replace: (flags: FeatureFlags) => void;
} | null>(null);
export function useFeatures() {
  const context = useContext(FeatureContext);
  if (!context) throw new Error("FeatureProvider required");
  return {
    ...context,
    allowed: (key: string) => isFeatureAllowed(key, context.flags, context.role),
    pathAllowed: (path: string) => {
      const f = featureForPath(path);
      return !f || isFeatureAllowed(f.key, context.flags, context.role);
    },
  };
}
export function useFeature(key: string) {
  const ctx = useFeatures();
  return { enabled: featureState(key, ctx.flags).enabled, allowed: ctx.allowed(key) };
}
