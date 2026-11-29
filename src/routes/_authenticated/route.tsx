import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { clearFeatureGuards, startFeatureGuards } from "@/lib/feature-route-guard";

export const Route = createFileRoute("/_authenticated")({
  staticData: { sitemap: "exclude-subtree" },
  ssr: false,
  beforeLoad: async ({ matches, context }) => {
    // Child feature guards normally start only after this session check returns. When a session
    // is stored, start their reads now so both checks run together; the child guard still decides.
    const { data: stored } = await supabase.auth.getSession();
    if (stored.session) {
      startFeatureGuards(
        matches.flatMap((m) => (m.staticData.feature ? [m.staticData.feature] : [])),
      );
      // Pages may also start their first data read now; the server authorises it as usual.
      for (const m of matches) m.staticData.warm?.(context.queryClient);
    } else clearFeatureGuards();
    const { data, error } = await supabase.auth.getUser();
    if (!data.user) {
      clearFeatureGuards();
      // A stored but expired/revoked session would make the sign-in page treat the visitor as
      // signed in and bounce them home; clear it locally so they land on sign-in.
      if (error && !["AuthRetryableFetchError", "AuthSessionMissingError"].includes(error.name))
        await Promise.race([
          supabase.auth.signOut({ scope: "local" }).catch(() => undefined),
          new Promise((r) => setTimeout(r, 1500)),
        ]);
      throw redirect({ to: "/auth" });
    }
  },
  component: AdminGate,
});

function AdminGate() {
  const { hasRole, loading, signOut } = useAuth();
  if (loading) return <div className="p-10 text-center text-sm text-muted-foreground">…</div>;
  if (!hasRole)
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="font-display text-2xl font-semibold text-foreground">{"No access yet"}</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          {"Your account has no access yet. Ask an administrator to add you."}
        </p>
        <button
          onClick={signOut}
          className="mt-6 rounded-[var(--radius-button)] border border-border px-4 py-2 text-sm text-foreground hover:bg-accent"
        >
          {"Sign out"}
        </button>
      </div>
    );
  return <Outlet />;
}
