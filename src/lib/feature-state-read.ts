import { FEATURES, AUDIENCES, type FeatureFlags } from "./features";

export function unavailableFeatureFlags(): FeatureFlags {
  return Object.fromEntries(
    FEATURES.map((f) => [f.key, { key: f.key, enabled: !!f.core, audience: "everyone" }]),
  ) as FeatureFlags;
}

export async function readFeatureState(
  read: () => PromiseLike<{ data: unknown[] | null; error: unknown }>,
): Promise<FeatureFlags> {
  try {
    const { data, error } = await read();
    if (error || !data) throw new Error("feature_state_unavailable");
    const rows = Object.fromEntries(
      data.map((value) => {
        const row = value as { key: string; enabled: boolean; audience: string };
        if (
          !row ||
          typeof row.key !== "string" ||
          typeof row.enabled !== "boolean" ||
          !AUDIENCES.some((a) => a === row.audience)
        )
          throw new Error("feature_state_unavailable");
        return [row.key, row];
      }),
    ) as FeatureFlags;
    return { ...unavailableFeatureFlags(), ...rows };
  } catch {
    throw new Error("feature_state_unavailable");
  }
}

/** Last successful server read; used only when a later read fails. */
export type FeatureStateCache = { flags: FeatureFlags | null; loggedAt: number };
export const serverFeatureCache: FeatureStateCache = { flags: null, loggedAt: 0 };

/**
 * Server read with outage handling: a fresh read always wins; on failure the last
 * successful flags are reused (even if old). With no previous value it throws
 * "feature_state_unavailable" so callers deny every non-core service.
 * The failure is logged at most once per minute.
 */
export async function cachedFeatureState(
  read: () => PromiseLike<{ data: unknown[] | null; error: unknown }>,
  cache: FeatureStateCache,
  onError: () => void,
  now = Date.now(),
): Promise<FeatureFlags> {
  try {
    const flags = await readFeatureState(read);
    cache.flags = flags;
    return flags;
  } catch {
    if (now - cache.loggedAt >= 60_000) {
      cache.loggedAt = now;
      onError();
    }
    if (cache.flags) return cache.flags;
    throw new Error("feature_state_unavailable");
  }
}
