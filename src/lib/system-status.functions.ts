import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertActiveAdmin } from "./admin-guard";
import { BUILD_ID } from "./build-id";
import { FEATURES } from "./features";
import { typedRpc } from "./typed-rpc";

type Ctx = { supabase: SupabaseClient; userId: string };

export interface SystemStatus {
  buildId: string;
  emailProvider: boolean;
  committeeReleased: boolean;
  requestEmailReleased: boolean;
  switchesOff: string[];
  jobs: { path: string; feature: string; name: string; on: boolean }[];
  errors24h: { total: number; criticalHigh: number } | null;
  lastSnapshot: { at: string; operation: string } | null;
}

/** One admin view of what is running: version, email, held notices, jobs, errors, backups. */
export const getSystemStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<SystemStatus> => {
    await assertActiveAdmin(context as never, "system_status");
    const db = (context as Ctx).supabase;
    const { emailConfigured } = await import("./email-sender.server");
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const [flags, gov, tracking, snap, errors] = await Promise.all([
      db.from("feature_flags").select("key,enabled"),
      db.from("gov_settings").select("notices_released").maybeSingle(),
      db.from("request_tracking_settings").select("email_delivery_released").maybeSingle(),
      db
        .from("radar_snapshots")
        .select("created_at,operation")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      typedRpc(db, "ops_errors_summary", { _from: since, _to: null }),
    ]);
    const enabled = new Map(
      ((flags.data ?? []) as { key: string; enabled: boolean }[]).map((f) => [f.key, f.enabled]),
    );
    const on = (key: string) => enabled.get(key) ?? true;
    const err = errors.error
      ? null
      : (errors.data as { total?: number; criticalHigh?: number } | null);
    const s = snap.data as { created_at: string; operation: string } | null;
    return {
      buildId: BUILD_ID,
      emailProvider: emailConfigured(),
      committeeReleased: !!(gov.data as { notices_released?: boolean } | null)?.notices_released,
      requestEmailReleased: !!(tracking.data as { email_delivery_released?: boolean } | null)
        ?.email_delivery_released,
      switchesOff: FEATURES.filter((f) => !f.core && !on(f.key)).map((f) => f.nameEn),
      jobs: FEATURES.flatMap((f) =>
        f.jobs.map((path) => ({ path, feature: f.key, name: f.nameEn, on: on(f.key) })),
      ),
      errors24h: err ? { total: err.total ?? 0, criticalHigh: err.criticalHigh ?? 0 } : null,
      lastSnapshot: s ? { at: s.created_at, operation: s.operation } : null,
    };
  });
