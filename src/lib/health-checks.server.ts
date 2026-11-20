/**
 * Server-only health runner. Each check has its own deadline (configured timeout, hard max 15 s)
 * and is isolated: one failing or throwing check records `unknown`/`monitor_error` and the run
 * continues. Results go through the service-role `ops_health_record`, which owns incidents,
 * recovery and deduplicated in-app alerts. No email is sent, no webhook is invoked and no AI
 * generation is requested — passive services use recent real outcomes.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { typedRpc, type RpcName, type RpcArgsParam } from "./typed-rpc";
import { deadline, fetchWithTimeout, raceAbort } from "./http-guard";
import { log } from "./logger";
import {
  classifyOutcomes,
  classifyProbe,
  safeCode,
  thrownCode,
  type CheckResult,
} from "./health-checks";
import { recordError } from "./error-monitoring.server";

export const HARD_MAX_TIMEOUT_MS = 15_000;
type Db = SupabaseClient;
export interface DueService {
  key: string;
  mode: "active" | "passive";
  timeout_ms: number;
  degraded_ms: number;
}
export interface HealthDeps {
  db: Db;
  env: Record<string, string | undefined>;
  fetch?: typeof fetch;
  now?: () => number;
}

const ms = (start: number, now: () => number) => Math.max(0, Math.round(now() - start));

export async function checkDatabase(svc: DueService, deps: HealthDeps): Promise<CheckResult> {
  const now = deps.now ?? Date.now;
  const start = now();
  const d = deadline(Math.min(svc.timeout_ms, HARD_MAX_TIMEOUT_MS));
  try {
    const q = deps.db.from("ops_services").select("key").limit(1).abortSignal(d.signal);
    const { error } = await raceAbort(Promise.resolve(q), d.signal);
    if (error) return { status: "down", latencyMs: ms(start, now), code: "query_failed" };
    return classifyProbe({ ok: true, status: 200, ms: ms(start, now) }, svc.degraded_ms);
  } catch (e) {
    return { status: "down", latencyMs: ms(start, now), code: thrownCode(e) };
  } finally {
    d.clear();
  }
}

/** Auth service's own lightweight health endpoint; URL and key never leave the server. */
export async function checkAuth(svc: DueService, deps: HealthDeps): Promise<CheckResult> {
  const base = deps.env["SUPABASE_URL"];
  const key = deps.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!base || !key) return { status: "unknown", latencyMs: null, code: "not_configured" };
  const now = deps.now ?? Date.now;
  const start = now();
  try {
    const res = await fetchWithTimeout(
      `${base.replace(/\/+$/, "")}/auth/v1/health`,
      { method: "GET", redirect: "error", headers: { apikey: key } },
      Math.min(svc.timeout_ms, HARD_MAX_TIMEOUT_MS),
      deps.fetch,
    );
    return classifyProbe({ ok: true, status: res.status, ms: ms(start, now) }, svc.degraded_ms);
  } catch (e) {
    return classifyProbe({ ok: false, error: e, ms: ms(start, now) }, svc.degraded_ms);
  }
}

const sinceIso = (deps: HealthDeps, hours: number) =>
  new Date((deps.now ?? Date.now)() - hours * 3_600_000).toISOString();

/** AI: last hour of real calls from the usage ledger (no test generation). */
export async function checkAi(svc: DueService, deps: HealthDeps): Promise<CheckResult> {
  const { data, error } = await deps.db
    .from("ai_usage")
    .select("status, error_code, latency_ms")
    .gte("finished_at", sinceIso(deps, 1))
    .in("status", ["ok", "error", "timeout"])
    .limit(200);
  if (error) return { status: "unknown", latencyMs: null, code: "monitor_error" };
  const rows = (data ?? []) as {
    status: string;
    error_code: string | null;
    latency_ms: number | null;
  }[];
  // Budget/quota refusals are our own policy, not provider health.
  const provider = rows.filter(
    (r) =>
      r.status === "ok" || !/quota|limit|blocked|budget|unpriced|disabled/.test(r.error_code ?? ""),
  );
  return classifyOutcomes(
    provider.map((r) => ({
      ok: r.status === "ok",
      code: r.status === "timeout" ? "timeout" : r.error_code,
      ms: r.latency_ms,
    })),
    svc.degraded_ms,
  );
}

/** Email: last 7 days of real digest sends (result codes only). */
export async function checkEmail(svc: DueService, deps: HealthDeps): Promise<CheckResult> {
  const { data, error } = await deps.db
    .from("digest_email_sends")
    .select("code")
    .gte("sent_at", sinceIso(deps, 24 * 7))
    .limit(500);
  if (error) return { status: "unknown", latencyMs: null, code: "monitor_error" };
  const rows = ((data ?? []) as { code: string }[]).filter(
    (r) => r.code !== "pending" && r.code !== "no_email" && r.code !== "no_recipients",
  );
  return classifyOutcomes(
    rows.map((r) => ({ ok: r.code === "ok", code: r.code })),
    svc.degraded_ms,
  );
}

/** Webhooks: last hour of real delivery attempts; never sends a test delivery. */
export async function checkWebhooks(svc: DueService, deps: HealthDeps): Promise<CheckResult> {
  const since = sinceIso(deps, 1);
  const { data, error } = await deps.db
    .from("webhook_deliveries")
    .select("status, last_error, sent_at, next_attempt_at")
    .or(`sent_at.gte.${since},next_attempt_at.gte.${since}`)
    .in("status", ["sent", "failed", "dead"])
    .limit(500);
  if (error) return { status: "unknown", latencyMs: null, code: "monitor_error" };
  const rows = (data ?? []) as { status: string; last_error: string | null }[];
  return classifyOutcomes(
    rows.map((r) => ({ ok: r.status === "sent", code: safeCode(r.last_error) })),
    svc.degraded_ms,
  );
}

export const CHECKS: Record<string, (s: DueService, d: HealthDeps) => Promise<CheckResult>> = {
  database: checkDatabase,
  auth: checkAuth,
  ai_provider: checkAi,
  email: checkEmail,
  webhooks: checkWebhooks,
};

export interface RunResult {
  checked: { service: string; status: string; code: string | null; event: string | null }[];
  failures: number;
}

/** Per-check cap so a scheduled run answers inside the scheduler's ~5 s HTTP timeout. */
export const CHECK_TIMEOUT_MS = 3_500;
/** Overall response budget for the scheduled route; remaining recording continues via waitUntil. */
export const RESPONSE_BUDGET_MS = 3_800;
const TIMEOUT: unique symbol = Symbol("timeout");

/**
 * Runs due checks in parallel (interval enforced in the database). `force` = admin "check now".
 * Each check is capped at `checkTimeoutMs` (≤ 3.5 s) via both its own AbortSignal deadline and a
 * race; a check that hits the cap is recorded as `unknown`/`timeout`, which the database neither
 * counts as a failure nor uses to open an incident. All work is bounded.
 */
export async function runHealthChecks(
  deps: HealthDeps,
  opts: {
    source: "scheduled" | "manual";
    force?: boolean;
    checkTimeoutMs?: number;
  } = { source: "scheduled" },
  checks = CHECKS,
): Promise<RunResult> {
  const rpc = <F extends RpcName>(fn: F, ...args: RpcArgsParam<F>) =>
    typedRpc(deps.db, fn, ...args);
  const now = deps.now ?? Date.now;
  const cap = Math.min(opts.checkTimeoutMs ?? CHECK_TIMEOUT_MS, CHECK_TIMEOUT_MS);
  const due = await rpc("ops_services_due", { _force: !!opts.force });
  if (due.error) throw new Error("monitoring_schedule_unavailable");
  const out: RunResult = { checked: [], failures: 0 };
  const services = (due.data ?? []) as DueService[];

  const runOne = async (svc: DueService): Promise<CheckResult> => {
    const check = checks[svc.key];
    if (!check) return { status: "unknown", latencyMs: null, code: "no_check" };
    const start = now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<typeof TIMEOUT>((resolve) => {
      timer = setTimeout(() => resolve(TIMEOUT), cap);
    });
    try {
      const bounded = { ...svc, timeout_ms: Math.min(svc.timeout_ms, cap) };
      const r = await Promise.race([check(bounded, deps), limit]);
      if (r === TIMEOUT) return { status: "unknown", latencyMs: ms(start, now), code: "timeout" };
      return r;
    } catch (e) {
      out.failures += 1;
      await recordError(
        {
          category: "job",
          severity: "medium",
          module: `health:${svc.key}`,
          message: `Health check failed to run: ${(e as Error)?.name ?? "error"}`,
        },
        { rpc, env: deps.env },
      );
      return { status: "unknown", latencyMs: null, code: "monitor_error" };
    } finally {
      clearTimeout(timer);
    }
  };

  const results = await Promise.all(services.map(runOne));
  out.checked = await Promise.all(
    services.map(async (svc, i) => {
      const result = results[i];
      if (!result) throw new Error("monitoring_result_unavailable");
      const source = svc.mode === "passive" ? "passive" : opts.source;
      const rec = await rpc("ops_health_record", {
        _service: svc.key,
        _status: result.status,
        _latency: result.latencyMs,
        _code: result.code,
        _source: source,
      });
      if (rec.error) {
        out.failures += 1;
        log.warn("health_record_failed", { service: svc.key });
      }
      const event = ((rec.data ?? {}) as { event?: string | null }).event ?? null;
      return { service: svc.key, status: result.status, code: result.code, event };
    }),
  );
  return out;
}

/**
 * Scheduled entry: answers within `budgetMs`. If recording has not finished by then, the
 * (already bounded) remainder is handed to the runtime's waitUntil hook and the reply says
 * `pending: true`. Never unbounded: every check is capped by `runHealthChecks`.
 */
export async function runHealthChecksWithin(
  deps: HealthDeps,
  opts: { source: "scheduled" | "manual"; checkTimeoutMs?: number },
  waitUntil: ((p: Promise<unknown>) => void) | undefined,
  budgetMs = RESPONSE_BUDGET_MS,
  checks = CHECKS,
): Promise<(RunResult & { pending?: false }) | { pending: true }> {
  const task = runHealthChecks(deps, opts, checks);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<typeof TIMEOUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMEOUT), budgetMs);
  });
  try {
    const r = await Promise.race([task, limit]);
    if (r !== TIMEOUT) return r;
    const tail = task.catch(() => log.warn("health_run_background_failed", {}));
    waitUntil?.(tail);
    return { pending: true };
  } finally {
    clearTimeout(timer);
  }
}
