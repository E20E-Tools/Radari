import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { typedRpc, type RpcArgsParam, type RpcName, type RpcReturns } from "./typed-rpc";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { assertActiveAdmin } from "./admin-guard";
import { safeDbMessage } from "./safe-db-error";
import {
  ERROR_STATUSES,
  errorSearchSchema,
  mapErrorGroup,
  type ErrorGroup,
  type ErrorSummary,
} from "./error-monitoring";
import type { HealthSummary } from "./health-checks";

type Ctx = { supabase: SupabaseClient; userId: string };
/** Typed against the generated schema (`typed-rpc.ts`). */
const rpc = <F extends RpcName>(ctx: Ctx, fn: F, ...args: RpcArgsParam<F>) =>
  typedRpc(ctx.supabase, fn, ...args);
async function call<F extends RpcName, T = RpcReturns<F>>(
  ctx: Ctx,
  fn: F,
  ...args: RpcArgsParam<F>
): Promise<T> {
  const { data, error } = await rpc(ctx, fn, ...args);
  if (error) {
    const msg = safeDbMessage(error.message, "monitoring");
    throw new Error(msg === "not_authorized" ? "You do not have access to monitoring." : msg);
  }
  return data as T;
}

// Every call is re-checked in the database (`ops_require` / `ops_require_admin`).
const base = [requireSupabaseAuth, featureGuard("ops_monitoring")] as const;
const rangeSchema = z
  .object({ from: z.string().datetime().optional(), to: z.string().datetime().optional() })
  .strict();

export const getMonitoringAccess = createServerFn({ method: "GET" })
  .middleware([...base])
  .handler(async ({ context }) => {
    const allowed = Boolean((await rpc(context, "ops_access")).data);
    const admin =
      allowed &&
      Boolean((await rpc(context, "is_active_admin", { _user_id: context.userId })).data);
    return { allowed, admin };
  });

export const getErrorSummary = createServerFn({ method: "POST" })
  .middleware([...base])
  .validator((d: unknown) => rangeSchema.parse(d ?? {}))
  .handler(async ({ data, context }) =>
    call<"ops_errors_summary", ErrorSummary>(context, "ops_errors_summary", {
      _from: data.from ?? null,
      _to: data.to ?? null,
    }),
  );

export const searchErrors = createServerFn({ method: "POST" })
  .middleware([...base])
  .validator((d: unknown) => errorSearchSchema.parse(d ?? {}))
  .handler(async ({ data, context }): Promise<{ errors: ErrorGroup[]; total: number }> => {
    const rows = await call<"ops_errors_search", Record<string, unknown>[]>(
      context,
      "ops_errors_search",
      {
        _from: data.from ?? null,
        _to: data.to ?? null,
        _severities: data.severities?.length ? data.severities : null,
        _categories: data.categories?.length ? data.categories : null,
        _statuses: data.statuses?.length ? data.statuses : null,
        _module: data.module || null,
        _environment: data.environment ?? null,
        _q: data.q || null,
        _id: data.id ?? null,
        _limit: data.limit,
        _offset: data.offset,
      },
    );
    const list = rows ?? [];
    return { errors: list.map(mapErrorGroup), total: Number(list[0]?.["total"] ?? 0) };
  });

export const setErrorStatus = createServerFn({ method: "POST" })
  .middleware([...base])
  .validator((d: unknown) =>
    z
      .object({ id: z.string().uuid(), status: z.enum(ERROR_STATUSES) })
      .strict()
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertActiveAdmin(context, "monitoring_error_status");
    await call(context, "ops_error_set_status", { _id: data.id, _status: data.status });
    return { ok: true };
  });

export const getHealthSummary = createServerFn({ method: "POST" })
  .middleware([...base])
  .validator((d: unknown) =>
    z
      .object({ days: z.number().int().min(1).max(30).default(7) })
      .strict()
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) =>
    call<"ops_health_summary", HealthSummary>(context, "ops_health_summary", { _days: data.days }),
  );

export const serviceConfigSchema = z
  .object({
    service: z.string().regex(/^[a-z_]{2,30}$/),
    intervalSeconds: z.number().int().min(60).max(86_400),
    timeoutMs: z.number().int().min(500).max(15_000),
    degradedMs: z.number().int().min(100).max(15_000),
    failThreshold: z.number().int().min(1).max(20),
    recoverThreshold: z.number().int().min(1).max(20),
    notify: z.boolean(),
    enabled: z.boolean(),
  })
  .strict();

export const setServiceConfig = createServerFn({ method: "POST" })
  .middleware([...base])
  .validator((d: unknown) => serviceConfigSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertActiveAdmin(context, "monitoring_service_config");
    await call(context, "ops_service_config_set", {
      _service: data.service,
      _interval: data.intervalSeconds,
      _timeout: data.timeoutMs,
      _degraded: data.degradedMs,
      _fail: data.failThreshold,
      _recover: data.recoverThreshold,
      _notify: data.notify,
      _enabled: data.enabled,
    });
    return { ok: true };
  });

/** Admin "check now": services checked in the last 60 s are skipped by the database. */
export const runHealthChecksNow = createServerFn({ method: "POST" })
  .middleware([...base])
  .handler(async ({ context }) => {
    await assertActiveAdmin(context, "monitoring_run_checks");
    if (!(await rpc(context, "ops_access")).data)
      throw new Error("You do not have access to monitoring.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { runHealthChecks } = await import("./health-checks.server");
    const r = await runHealthChecks(
      { db: supabaseAdmin, env: process.env as Record<string, string | undefined> },
      { source: "manual", force: true },
    );
    return { checked: r.checked.length, failures: r.failures };
  });

export const previewMonitoringPrune = createServerFn({ method: "POST" })
  .middleware([...base])
  .handler(async ({ context }) => {
    await assertActiveAdmin(context, "monitoring_prune_preview");
    return call<
      "ops_monitoring_prune_preview",
      {
        dryRun: true;
        cutoff: string;
        checks: number;
        incidents: number;
        errorGroups: number;
        dailyRows: number;
      }
    >(context, "ops_monitoring_prune_preview");
  });

/**
 * Admin-only: every scheduled job with its schedule, whether this deployment can call it on a
 * schedule (CRON_SECRET present; the value is never read out) and its last recorded run.
 */
export const getJobStatus = createServerFn({ method: "GET" })
  .middleware([...base])
  .handler(async ({ context }) => {
    await assertActiveAdmin(context, "job_status");
    const { JOBS, JOB_RUN_ACTION } = await import("./job-runs");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("admin_activity")
      .select("target,outcome,details,created_at")
      .eq("action", JOB_RUN_ACTION)
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) throw new Error("Could not load job runs.");
    await supabaseAdmin.rpc("ops_trends_late_check").then(
      () => undefined,
      () => undefined,
    );
    const latest = new Map<string, (typeof data)[number]>();
    for (const r of data ?? []) if (r.target && !latest.has(r.target)) latest.set(r.target, r);
    const cronSecret = Boolean(process.env["CRON_SECRET"]);
    const jobs = JOBS.map((j) => {
      const r = latest.get(j.id);
      const status = Number.parseInt(r?.details ?? "", 10);
      return {
        ...j,
        scheduled: Boolean(j.cron) && cronSecret,
        last: r
          ? {
              at: r.created_at,
              ok: r.outcome === "success",
              status: Number.isFinite(status) ? status : 0,
              summary: (r.details ?? "").replace(/^\d+\s*/, ""),
            }
          : null,
      };
    });
    return { cronSecret, jobs };
  });
