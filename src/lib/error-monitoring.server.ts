/**
 * Server-only error recorder. Redacts + fingerprints via `error-monitoring.ts`, stores through the
 * service-role `ops_error_record` function. Records stay in-app only (no external sink, by owner
 * decision). Never throws and never blocks the original error path:
 * callers keep their own handling and logging.
 */
import { log } from "./logger";
import { typedRpc, type RpcArgs, type RpcResult } from "./typed-rpc";
import {
  describeThrown,
  prepareError,
  type ErrorCategory,
  type ErrorInput,
  type ErrorSeverity,
} from "./error-monitoring";

type Rpc = (
  fn: "ops_error_record",
  args: RpcArgs<"ops_error_record">,
) => RpcResult<"ops_error_record">;

export interface RecordDeps {
  rpc?: Rpc;
  env?: Record<string, string | undefined>;
}

/** Per-isolate guard against error storms (each worker isolate keeps its own window). */
const recent = new Map<string, number>();
const STORM_WINDOW_MS = 10_000;
export function shouldSuppress(fingerprint: string, now = Date.now()): boolean {
  const last = recent.get(fingerprint);
  if (recent.size > 500) recent.clear();
  if (last !== undefined && now - last < STORM_WINDOW_MS) return true;
  recent.set(fingerprint, now);
  return false;
}
export function resetSuppression() {
  recent.clear();
}

function environment(env: Record<string, string | undefined>): string {
  const v = (env["APP_ENV"] ?? env["NODE_ENV"] ?? "production").toLowerCase();
  return /^[a-z0-9_-]{1,20}$/.test(v) ? v : "production";
}

async function defaultRpc(): Promise<Rpc> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return (fn, args) => typedRpc(supabaseAdmin, fn, args);
}

/** Records one error. Returns the stored outcome; never throws. */
export async function recordError(
  input: ErrorInput,
  opts: { trust?: "server" | "client_reported" } & RecordDeps = {},
): Promise<"stored" | "suppressed" | "failed"> {
  try {
    const env = opts.env ?? (process.env as Record<string, string | undefined>);
    const p = await prepareError(input);
    if (shouldSuppress(p.fingerprint)) return "suppressed";
    const rpc = opts.rpc ?? (await defaultRpc());
    const { error } = await rpc("ops_error_record", {
      _fingerprint: p.fingerprint,
      _category: p.category,
      _severity: p.severity,
      _environment: environment(env),
      _app_version: (env["APP_VERSION"] ?? "").slice(0, 40),
      _module: p.module,
      _message: p.message,
      _stack: p.stack,
      _trust: opts.trust ?? "server",
      _request_id: p.requestId,
    });
    if (error) {
      // Monitoring failure must stay visible but must not replace the original error.
      log.warn("error_monitor_store_failed", { category: p.category });
      return "failed";
    }
    return "stored";
  } catch {
    log.warn("error_monitor_store_failed", { category: input.category });
    return "failed";
  }
}

/** Convenience: record a thrown value. */
export function recordThrown(
  error: unknown,
  ctx: {
    category: ErrorCategory;
    severity?: ErrorSeverity;
    module: string;
    requestId?: string | null;
  },
  deps?: RecordDeps,
) {
  const d = describeThrown(error);
  return recordError(
    {
      category: ctx.category,
      severity: ctx.severity ?? "high",
      module: ctx.module,
      message: d.message,
      stack: d.stack,
      requestId: ctx.requestId ?? null,
    },
    deps,
  );
}

/** Fire-and-forget for synchronous call sites (logging paths). */
export function reportServerError(input: ErrorInput, deps?: RecordDeps): void {
  void recordError(input, deps).catch(() => undefined);
}

/**
 * Wraps a scheduled job handler: failures are recorded as `job` errors and still surface as a 500,
 * so the scheduler sees the failure (never swallowed).
 */
export async function withJobMonitoring(
  name: string,
  run: () => Promise<Response>,
  deps?: RecordDeps,
): Promise<Response> {
  try {
    const res = await run();
    if (res.status >= 500) {
      await recordError(
        {
          category: "job",
          severity: "high",
          module: `job:${name}`,
          message: `Job returned HTTP ${res.status}`,
        },
        deps,
      );
    }
    return res;
  } catch (e) {
    await recordThrown(e, { category: "job", severity: "high", module: `job:${name}` }, deps);
    log.error("job_failed", { job: name, error: e });
    return Response.json({ success: false, error: "job_failed" }, { status: 500 });
  }
}
