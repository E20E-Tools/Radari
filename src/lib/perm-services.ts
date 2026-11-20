import { typedRpc } from "./typed-rpc";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./auth";

/**
 * Services an admin explicitly set to "No access" for the signed-in user (database
 * `perm_my_denied_services`), as `{ key: "none" }`. Role defaults never appear here, so
 * pages allowed by their own gates stay visible. Navigation/display only: returns null when signed out, loading or unavailable, which hides nothing.
 */
export function useMyServiceLevels(): Record<string, string> | null {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ["perm", "my-denied-services", user?.id ?? "anon"],
    enabled: Boolean(user),
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await typedRpc(supabase, "perm_my_denied_services");
      if (error || !Array.isArray(data)) return null;
      return Object.fromEntries(
        data
          .map((r) =>
            typeof r === "string" ? r : (r as Record<string, unknown>)?.["perm_my_denied_services"],
          )
          .filter((k): k is string => typeof k === "string")
          .map((k) => [k, "none"]),
      );
    },
  });
  return user ? (q.data ?? null) : null;
}

const EMPTY: ReadonlySet<string> = new Set();
/**
 * Technologies the signed-in user may view but not edit (database `perm_my_locked_technologies`).
 * Display only; empty when signed out, loading, or before the server enforcement is installed.
 */
export function useMyLockedTechnologies(): ReadonlySet<string> {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ["perm", "my-locked-technologies", user?.id ?? "anon"],
    enabled: Boolean(user),
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await typedRpc(supabase, "perm_my_locked_technologies");
      if (error || !Array.isArray(data)) return EMPTY;
      return new Set(data.map(String));
    },
  });
  return user ? (q.data ?? EMPTY) : EMPTY;
}
