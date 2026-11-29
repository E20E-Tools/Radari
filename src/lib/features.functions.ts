import { createServerFn, createMiddleware } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertActiveAdmin } from "./admin-guard";
import { log } from "./logger";
import { AUDIENCES, isFeatureAllowed } from "./features";
import { serviceCheckOutcome, serviceForFeature } from "./perm-matrix";
import { typedRpc, type RpcCapable } from "@/lib/typed-rpc";

export function featureGuard(key: string) {
  return createMiddleware({ type: "function" }).server(async ({ next, context }) => {
    const { requireFeature } = await import("./features.server");
    const ctx = (context ?? {}) as unknown as { supabase?: unknown; userId?: string };
    await requireFeature(
      key,
      ctx.userId && ctx.supabase ? { supabase: ctx.supabase, userId: ctx.userId } : undefined,
    );
    const svc = serviceForFeature(key);
    if (svc && ctx.userId && ctx.supabase) await requireService(ctx.supabase, svc);
    return next();
  });
}

/**
 * Throws unless the caller may use `svc`: denied only on an explicit "No access" grant
 * (`perm_require_service`); admins are never denied. Call from server functions whose
 * service is not covered by a feature switch.
 */
export async function requireService(supabase: unknown, svc: string): Promise<void> {
  const { error } = await typedRpc(supabase as RpcCapable, "perm_require_service", { _svc: svc });
  const outcome = serviceCheckOutcome(error);
  if (outcome === "denied") throw new Error(`permission_denied: You don't have access to ${svc}.`);
  if (outcome === "error") throw new Error("permission_check_failed: Please try again.");
}

export const readFeatureFlags = createServerFn({ method: "GET" }).handler(async () => {
  const { getFeatureState } = await import("./features.server");
  return getFeatureState();
});
export const checkFeatureAccess = createServerFn({ method: "GET" })
  .validator((data: unknown) => z.object({ key: z.string().max(80) }).parse(data))
  .handler(async ({ data }) => {
    const { getFeatureState, requestFeatureRole } = await import("./features.server");
    // Independent reads; run them together instead of one after the other.
    const [flags, role] = await Promise.all([getFeatureState(), requestFeatureRole(getRequest())]);
    return { allowed: isFeatureAllowed(data.key, flags, role) };
  });
export const readFeatureAdministration = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertActiveAdmin(context, "feature_flags");
    const [flags, events, registry] = await Promise.all([
      context.supabase.rpc("feature_flags_admin"),
      context.supabase
        .from("feature_flag_events")
        .select("id,key,old_enabled,new_enabled,old_audience,new_audience,reason,actor,created_at")
        .order("id", { ascending: false })
        .limit(100),
      context.supabase
        .from("feature_registry")
        .select("key,core,default_on,depends_on,depends_on_any"),
    ]);
    if (flags.error || events.error || registry.error)
      throw new Error("Unable to read feature history");
    const flagRows = Array.isArray(flags.data) ? flags.data : [];
    const ids = [
      ...new Set([
        ...(events.data ?? []).map((e) => e.actor),
        ...flagRows
          .map((row) => (row as unknown as { updated_by?: string }).updated_by)
          .filter((id): id is string => !!id),
      ]),
    ];
    const { data: names, error: namesError } = await context.supabase.rpc("feature_actor_names", {
      _ids: ids,
    });
    if (namesError) throw new Error("Unable to read feature authors");
    const { count } = await context.supabase
      .from("technology_requests")
      .select("id", { count: "exact", head: true })
      .is("published_at", null);
    return {
      flags: flags.data,
      registry: registry.data ?? [],
      events: events.data ?? [],
      names: (names ?? {}) as Record<string, string>,
      openRequests: count ?? 0,
    };
  });
export const saveFeatureFlags = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        changes: z
          .array(
            z.object({
              key: z.string().max(80),
              enabled: z.boolean(),
              audience: z.enum(AUDIENCES),
            }),
          )
          .min(1)
          .max(100),
        reason: z.string().trim().min(5).max(1000),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertActiveAdmin(context, "feature.toggle");
    const { error } = await context.supabase.rpc("feature_flag_set", {
      _changes: data.changes,
      _reason: data.reason,
    });
    if (error) {
      log.error("feature_flags_save_failed", { message: error.message });
      throw new Error("feature_flags_save_failed");
    }
    const { invalidateFeatureState } = await import("./features.server");
    invalidateFeatureState();
    return { ok: true as const };
  });
