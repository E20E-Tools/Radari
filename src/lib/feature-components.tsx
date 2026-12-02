import { useEffect, useState, type ReactNode } from "react";
import { useLocation, Link, Navigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./auth";
import { useI18n } from "./i18n";
import { featureForPath, type FeatureFlags, type FeatureRole } from "./features";
import { Button } from "@/components/ui/button";
import { FeatureContext, useFeatures } from "./feature-context";
import { useMyServiceLevels } from "./perm-services";
import { isPathDenied } from "./perm-matrix";
import { readFeatureState, unavailableFeatureFlags } from "./feature-state-read";

export function FeatureProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const role: FeatureRole = !auth.user
    ? "guest"
    : auth.isAdmin
      ? "admin"
      : auth.canEdit
        ? "editor"
        : auth.hasRole
          ? "viewer"
          : "signed_in";
  const [flags, setFlags] = useState<FeatureFlags>(unavailableFeatureFlags);
  const [ready, setReady] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  async function refresh() {
    try {
      setLoadFailed(false);
      setFlags(
        await readFeatureState(() =>
          supabase.from("feature_flags_public").select("key,enabled,audience"),
        ),
      );
    } catch {
      setLoadFailed(true);
      setFlags(unavailableFeatureFlags());
    } finally {
      setReady(true);
    }
  }
  useEffect(() => {
    if (loadFailed) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.user?.id]);
  useEffect(() => {
    void refresh();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const channel = supabase
      .channel(`features-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "feature_flags" }, () => {
        clearTimeout(timeout);
        timeout = setTimeout(() => void refresh(), 500);
      })
      .subscribe();
    // Also refresh on focus; realtime reconnects can miss an update.
    const focus = () => void refresh();
    window.addEventListener("focus", focus);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener("focus", focus);
      void supabase.removeChannel(channel);
    };
  }, []);
  return (
    <FeatureContext.Provider
      value={{
        flags,
        role,
        ready: ready && !auth.loading,
        loadFailed,
        refresh,
        replace: setFlags,
      }}
    >
      {children}
    </FeatureContext.Provider>
  );
}
export function FeatureGate({
  feature,
  children,
  fallback = null,
}: {
  feature: string;
  children: ReactNode;
  /** Shown when the feature is off (e.g. an admin note); nothing by default. */
  fallback?: ReactNode;
}) {
  const { allowed, ready } = useFeatures();
  if (!ready) return null;
  return allowed(feature) ? children : fallback;
}

/** Admin note for a switched-off service, with the way to turn it on. */
export function FeatureOffNote({ name, why }: { name: string; why: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border bg-muted/30 p-4 text-sm">
      <div className="min-w-0">
        <p className="font-semibold text-foreground">{name} is switched off</p>
        <p className="text-muted-foreground">{why}</p>
      </div>
      <Button asChild variant="outline" size="sm">
        <Link to="/manage" search={{ section: "health", tab: "features" }}>
          Turn on in Features
        </Link>
      </Button>
    </div>
  );
}
/** Page-shaped placeholder while access is checked, so the screen is never blank. */
export function PageSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading"
      className="mx-auto w-full max-w-6xl space-y-5 px-4 py-6 sm:px-6"
    >
      {/* The page's own title arrives with it; until then screen readers still get one h1. */}
      <h1 className="sr-only">Loading page</h1>
      <div className="h-4 w-28 animate-pulse rounded bg-muted motion-reduce:animate-none" />
      <div className="h-8 w-64 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />
      <div className="h-4 w-96 max-w-full animate-pulse rounded bg-muted motion-reduce:animate-none" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div
            key={i}
            className="h-32 animate-pulse rounded-xl border border-border bg-card motion-reduce:animate-none"
          />
        ))}
      </div>
    </div>
  );
}

export function FeatureRouteBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const ctx = useFeatures();
  const feature = featureForPath(pathname);
  const levels = useMyServiceLevels();
  if (isPathDenied(pathname, levels)) return <ServiceDenied />;
  if (!feature || feature.core) return children;
  if (!ctx.ready) return <PageSkeleton />;
  // A failed read (often an expired session) is not proof the feature is off; let the sign-in gate act.
  if (ctx.loadFailed) return null;
  if (!ctx.allowed(feature.key))
    return <Navigate to="/unavailable" search={{ f: feature.key }} replace />;
  return children;
}
export function UnavailableContent({ featureKey }: { featureKey: string }) {
  const { tx } = useI18n();
  const { isAdmin } = useAuth();
  return (
    <section className="mx-auto max-w-2xl space-y-4 px-4 py-16 text-center" dir="ltr">
      <h1 className="text-2xl font-semibold">{tx("Service unavailable")}</h1>
      <p className="text-muted-foreground">
        {tx("This service is currently disabled by the administrator")}
      </p>
      {isAdmin && (
        <p className="text-sm text-muted-foreground">{tx("Enable it in Settings → Features")}</p>
      )}
      <Button asChild>
        <Link to="/">{tx("Home")}</Link>
      </Button>
      <span className="sr-only">{featureKey}</span>
    </section>
  );
}

/** Shown when the user's service grants explicitly deny a page; the server still enforces data access. */
function ServiceDenied() {
  const { tx } = useI18n();
  return (
    <div className="mx-auto max-w-lg px-4 py-16 text-center" role="alert">
      <h1 className="font-display text-xl font-semibold text-foreground">
        {tx("No access to this page")}
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {tx("Your access settings do not include this page. Ask an administrator if you need it.")}
      </p>
      <Button asChild className="mt-6">
        <Link to="/">{tx("Back to the radar")}</Link>
      </Button>
    </div>
  );
}
