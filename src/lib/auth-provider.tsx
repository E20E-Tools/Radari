import { useEffect, useRef, useState, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";
import { AuthContext } from "./auth";
import { clearRequestDrafts } from "./requests";
import { identityChanged, isAccountScopedQuery } from "./account-query-isolation";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [canEdit, setCanEdit] = useState(false);
  const [hasRole, setHasRole] = useState(false);
  const [tick, setTick] = useState(0);
  const [loading, setLoading] = useState(true);
  // Every role check captures a generation; only the newest check for the current account applies.
  const generation = useRef(0);
  const currentId = useRef<string | null>(null);
  const cachedId = useRef<string | null | undefined>(undefined);
  const queryClient = useQueryClient();

  useEffect(() => {
    const check = async (u: User | null) => {
      const gen = ++generation.current;
      const switched = currentId.current !== (u?.id ?? null);
      currentId.current = u?.id ?? null;
      if (identityChanged(cachedId.current, currentId.current)) {
        // Sensitive cached reads belong to the previous account: cancel and drop them.
        void queryClient.cancelQueries({ predicate: isAccountScopedQuery });
        queryClient.removeQueries({ predicate: isAccountScopedQuery });
      }
      cachedId.current = currentId.current;
      setUser(u);
      if (switched) {
        // Never carry the previous account's flags while the new check is unresolved.
        setIsAdmin(false);
        setCanEdit(false);
        setHasRole(false);
        setLoading(!!u);
      }
      if (!u) {
        clearRequestDrafts();
        setIsAdmin(false);
        setCanEdit(false);
        setHasRole(false);
        setLoading(false);
        return;
      }
      const { data } = await supabase.from("user_roles").select("role").eq("user_id", u.id);
      if (gen !== generation.current || currentId.current !== u.id) return; // stale response
      const roles = (data ?? []).map((r) => r.role as string);
      setIsAdmin(roles.includes("admin"));
      setCanEdit(roles.includes("admin") || roles.includes("editor"));
      setHasRole(roles.some((r) => ["admin", "editor", "viewer"].includes(r)));
      setLoading(false);
    };
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (
        event === "SIGNED_IN" ||
        event === "SIGNED_OUT" ||
        event === "USER_UPDATED" ||
        event === "INITIAL_SESSION"
      ) {
        setTimeout(() => check(session?.user ?? null), 0);
      }
      // Non-authoritative client signal (stored as source=client, trusted=false). Trusted sign-ins come from admin_auth_events.
      if (event === "SIGNED_IN" && session?.user) {
        const k = `signin-logged-${session.user.id}`;
        if (!sessionStorage.getItem(k)) {
          sessionStorage.setItem(k, "1");
          setTimeout(() => {
            void supabase.rpc("log_client_signin");
          }, 0);
        }
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [tick, queryClient]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAdmin,
        canEdit,
        hasRole,
        refreshRole: () => setTick((n) => n + 1),
        loading,
        signOut: async () => {
          await supabase.auth.signOut();
        },
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
