import { timingSafeEqual } from "node:crypto";
import { db } from "./db";

/**
 * Prometheus metrics at GET /metrics, in the text exposition format (EA-Hub self-host's set, with
 * the backup state added so alerts need no other exporter). Enabled only when METRICS_TOKEN is
 * set; scrapers send "Authorization: Bearer <token>". Without the token the path answers 404, as
 * if it did not exist. No user data is exposed: counts, times and sizes only.
 */

const started = Date.now();
const requests = new Map<string, number>();
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

export function countRequest(method: string): void {
  const key = METHODS.includes(method) ? method : "OTHER";
  requests.set(key, (requests.get(key) ?? 0) + 1);
}

export function tokenMatches(header: string | null, token: string): boolean {
  const given = Buffer.from(header?.replace(/^Bearer\s+/i, "") ?? "");
  const expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

interface BackupState {
  lastOk: number;
  lastFailed: number;
  restoreTestFailed: number;
  offsiteFailed: number;
}

async function backupState(): Promise<BackupState | null> {
  try {
    const [row] = (await db().unsafe(
      `select coalesce(extract(epoch from max(created_at) filter (where status = 'ok')), 0)::float8 as last_ok,
              coalesce(extract(epoch from max(created_at) filter (where status = 'failed')), 0)::float8 as last_failed,
              (select count(*) from (select restore_test from selfhost.backups where restore_test is not null
                 order by restore_tested_at desc nulls last limit 1) t where t.restore_test = 'failed')::int as restore_failed,
              count(*) filter (where offsite_status = 'failed')::int as offsite_failed
         from selfhost.backups where status <> 'deleted'`,
    )) as unknown as {
      last_ok: number;
      last_failed: number;
      restore_failed: number;
      offsite_failed: number;
    }[];
    if (!row) return null;
    return {
      lastOk: Number(row.last_ok),
      lastFailed: Number(row.last_failed),
      restoreTestFailed: Number(row.restore_failed),
      offsiteFailed: Number(row.offsite_failed),
    };
  } catch {
    return null;
  }
}

export async function metricsResponse(request: Request): Promise<Response> {
  const token = process.env["METRICS_TOKEN"]?.trim();
  if (!token) return new Response("Not found", { status: 404 });
  if (!tokenMatches(request.headers.get("authorization"), token))
    return new Response("Unauthorized", { status: 401 });

  let dbUp = 0;
  let dbSeconds = 0;
  try {
    const t0 = performance.now();
    await db()`select 1`;
    dbSeconds = (performance.now() - t0) / 1000;
    dbUp = 1;
  } catch {
    dbUp = 0;
  }
  const backups = dbUp ? await backupState() : null;
  const mem = process.memoryUsage();
  const gauge = (name: string, help: string, value: number | string) => [
    `# HELP ${name} ${help}`,
    `# TYPE ${name} gauge`,
    `${name} ${value}`,
  ];
  const lines: string[] = [
    ...gauge("radar_up", "1 when the app process is serving requests.", 1),
    ...gauge("radar_database_up", "1 when PostgreSQL answered the health query.", dbUp),
    ...gauge(
      "radar_database_ping_seconds",
      "Time taken by the health query.",
      dbSeconds.toFixed(6),
    ),
    "# HELP radar_http_requests_total HTTP requests received, by method.",
    "# TYPE radar_http_requests_total counter",
    ...[...requests.entries()].map(([m, n]) => `radar_http_requests_total{method="${m}"} ${n}`),
    ...gauge(
      "process_uptime_seconds",
      "Seconds since the app process started.",
      ((Date.now() - started) / 1000).toFixed(0),
    ),
    ...gauge("process_resident_memory_bytes", "Resident memory size in bytes.", mem.rss),
    ...gauge("nodejs_heap_used_bytes", "V8 heap in use.", mem.heapUsed),
  ];
  if (backups)
    lines.push(
      ...gauge(
        "radar_backup_last_success_timestamp_seconds",
        "Time of the newest successful backup (0 = none).",
        backups.lastOk.toFixed(0),
      ),
      ...gauge(
        "radar_backup_last_failure_timestamp_seconds",
        "Time of the newest failed backup (0 = none).",
        backups.lastFailed.toFixed(0),
      ),
      ...gauge(
        "radar_backup_restore_test_failed",
        "1 when the newest restore test failed.",
        backups.restoreTestFailed ? 1 : 0,
      ),
      ...gauge(
        "radar_backup_offsite_failed",
        "Backups whose off-server copy failed.",
        backups.offsiteFailed,
      ),
    );
  return new Response(lines.join("\n") + "\n", {
    headers: {
      "content-type": "text/plain; version=0.0.4; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
