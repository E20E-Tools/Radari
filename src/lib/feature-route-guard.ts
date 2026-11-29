import { featureState, isFeatureAllowed, type FeatureFlags } from "./features";
import { readFeatureFlags, checkFeatureAccess } from "./features.functions";

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption {
    /** The key this route's beforeLoad passes to guardFeatureRoute, so /_authenticated can start
     * the check alongside its session check (feature-route-guard.test.ts keeps the two equal). */
    feature?: string;
    /** Starts this page's first data read while /_authenticated verifies a stored session. Only
     * for reads the server authorises on its own (server functions, RLS): an early start shows
     * nothing the caller could not already load, it only saves the wait. */
    warm?: (queryClient: import("@tanstack/react-query").QueryClient) => void;
  }
}

type GuardReads = [FeatureFlags, boolean];

// Both reads are independent; run them together instead of one round trip after the other.
function readGuard(key: string): Promise<GuardReads> {
  return Promise.all([
    readFeatureFlags(),
    typeof window === "undefined"
      ? true
      : checkFeatureAccess({ data: { key } }).then((r) => r.allowed),
  ]);
}

// Reads started early for the navigation in progress. One use each, a few seconds at most, and
// cleared whenever a new /_authenticated navigation starts or its session check fails, so a
// result read under one session is never reused under another.
const early = new Map<string, { at: number; reads: Promise<GuardReads> }>();
const EARLY_MS = 5000;

/** Client only: start `key`'s guard reads now; that route's own guardFeatureRoute uses them. */
export function startFeatureGuards(keys: string[]) {
  early.clear();
  if (typeof window === "undefined") return;
  for (const key of new Set(keys)) {
    const reads = readGuard(key);
    reads.catch(() => undefined); // a failure is retried by the route's own guard
    early.set(key, { at: Date.now(), reads });
  }
}

export function clearFeatureGuards() {
  early.clear();
}

function takeGuardReads(key: string): Promise<GuardReads> {
  const started = early.get(key);
  early.delete(key);
  if (!started || Date.now() - started.at > EARLY_MS) return readGuard(key);
  return started.reads.catch(() => readGuard(key));
}

// Public enabled-state guard works in SSR; interactive audience is checked again before rendering.
export async function guardFeatureRoute(key: string) {
  const [flags, audienceAllowed] = await takeGuardReads(key);
  const state = featureState(key, flags);
  const neutral = Object.fromEntries(
    Object.entries(flags).map(([k, v]) => [k, { ...v, audience: "everyone" }]),
  ) as FeatureFlags;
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
