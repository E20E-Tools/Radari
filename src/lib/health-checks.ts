/**
 * Service health classification (pure). Active checks hit only lightweight endpoints with strict
 * deadlines; passive services (AI, email, webhooks) are judged from recent real outcomes and are
 * Unknown when there is no recent evidence — never by sending email, calling webhooks or paid AI.
 */
export const HEALTH_STATUSES = ["operational", "degraded", "down", "unknown"] as const;
export type HealthStatus = (typeof HEALTH_STATUSES)[number];

export interface CheckResult {
  status: HealthStatus;
  latencyMs: number | null;
  code: string | null;
}

/** Safe error code for an HTTP probe; never includes provider bodies or URLs. */
export function httpCode(status: number): string {
  if (status === 401 || status === 403) return "invalid_credentials";
  if (status === 404) return "not_found";
  if (status === 408 || status === 504) return "timeout";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "server_error";
  return `http_${status}`;
}

export function thrownCode(e: unknown): string {
  const name = (e as { name?: string } | null)?.name ?? "";
  if (/Deadline|Timeout|Abort/i.test(name)) return "timeout";
  if (/Cancel/i.test(name)) return "cancelled";
  return "network_error";
}

/** Classifies an HTTP probe: slow = degraded, auth/5xx/timeout = down. */
export function classifyProbe(
  r: { ok: true; status: number; ms: number } | { ok: false; error: unknown; ms: number },
  degradedMs: number,
): CheckResult {
  if (!r.ok) return { status: "down", latencyMs: r.ms, code: thrownCode(r.error) };
  if (r.status >= 200 && r.status < 300) {
    return r.ms > degradedMs
      ? { status: "degraded", latencyMs: r.ms, code: "slow_response" }
      : { status: "operational", latencyMs: r.ms, code: null };
  }
  if (r.status === 429) return { status: "degraded", latencyMs: r.ms, code: "rate_limited" };
  return { status: "down", latencyMs: r.ms, code: httpCode(r.status) };
}

/**
 * Passive evaluation from recent real outcomes (ok/failed counts). No evidence → unknown.
 * All failed → down; failure share ≥ 25 % → degraded; otherwise operational.
 */
export function classifyOutcomes(
  outcomes: { ok: boolean; code?: string | null; ms?: number | null }[],
  degradedMs: number,
): CheckResult {
  if (!outcomes.length) return { status: "unknown", latencyMs: null, code: "no_recent_activity" };
  const failed = outcomes.filter((o) => !o.ok);
  const lat = outcomes.map((o) => o.ms).filter((m): m is number => typeof m === "number");
  const avg = lat.length ? Math.round(lat.reduce((a, b) => a + b, 0) / lat.length) : null;
  const code = failed.length ? safeCode(failed[failed.length - 1]?.code) : null;
  if (failed.length === outcomes.length) return { status: "down", latencyMs: avg, code };
  if (failed.length / outcomes.length >= 0.25) return { status: "degraded", latencyMs: avg, code };
  if (avg !== null && avg > degradedMs)
    return { status: "degraded", latencyMs: avg, code: "slow_response" };
  return { status: "operational", latencyMs: avg, code: null };
}

export function safeCode(code: unknown): string {
  const c = typeof code === "string" ? code.toLowerCase() : "";
  return /^[a-z0-9_]{1,40}$/.test(c) ? c : "failed";
}

/** Overall: any down → down; any degraded → degraded; all unknown → unknown. */
export function overallStatus(statuses: HealthStatus[]): HealthStatus {
  if (statuses.includes("down")) return "down";
  if (statuses.includes("degraded")) return "degraded";
  if (statuses.length && statuses.every((s) => s === "unknown")) return "unknown";
  return "operational";
}

export const STATUS_LABELS: Record<HealthStatus, string> = {
  operational: "Operational",
  degraded: "Degraded",
  down: "Down",
  unknown: "Unknown",
};

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

export interface ServiceHealth {
  key: string;
  label: string;
  mode: "active" | "passive";
  enabled: boolean;
  status: HealthStatus;
  stale: boolean;
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastErrorCode: string | null;
  latencyMs: number | null;
  failureCount: number;
  openIncident: string | null;
  availability: number | null;
  checks: number;
  daily: { day: string; uptime: number | null; avgMs: number | null; checks: number }[];
  config: {
    intervalSeconds: number;
    timeoutMs: number;
    degradedMs: number;
    failThreshold: number;
    recoverThreshold: number;
    notify: boolean;
  } | null;
}

export interface HealthSummary {
  days: number;
  isAdmin: boolean;
  services: ServiceHealth[];
  incidents: {
    id: string;
    service: string;
    startedAt: string;
    endedAt: string | null;
    worstStatus: "degraded" | "down";
    errorCode: string | null;
    failedChecks: number;
    durationSeconds: number;
  }[];
  failures: {
    service: string;
    checkedAt: string;
    status: HealthStatus;
    errorCode: string | null;
    latencyMs: number | null;
  }[];
}
