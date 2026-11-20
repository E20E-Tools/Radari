import { featureState, isFeatureAllowed, type FeatureFlags } from "./features";
import { readFeatureFlags, checkFeatureAccess } from "./features.functions";

// Public enabled-state guard works in SSR; interactive audience is checked again before rendering.
export async function guardFeatureRoute(key: string) {
  const flags = await readFeatureFlags();
  const state = featureState(key, flags);
  const neutral = Object.fromEntries(
    Object.entries(flags).map(([k, v]) => [k, { ...v, audience: "everyone" }]),
  ) as FeatureFlags;
  const audienceAllowed =
    typeof window === "undefined" || (await checkFeatureAccess({ data: { key } })).allowed;
  if (!state.enabled || !isFeatureAllowed(key, neutral, "admin") || !audienceAllowed) {
    const { redirect } = await import("@tanstack/react-router");
    // An expired or revoked stored session also fails these checks; send it to sign-in (guests keep /unavailable).
    if (typeof window !== "undefined") {
      const { supabase } = await import("@/integrations/supabase/client");
      const { data, error } = await supabase.auth.getUser();
      if (
        !data.user &&
        error &&
        !["AuthRetryableFetchError", "AuthSessionMissingError"].includes(error.name)
      ) {
        await Promise.race([
          supabase.auth.signOut({ scope: "local" }).catch(() => undefined),
          new Promise((r) => setTimeout(r, 1500)),
        ]);
        throw redirect({ to: "/auth" });
      }
    }
    throw redirect({ to: "/unavailable", search: { f: key } });
  }
}
