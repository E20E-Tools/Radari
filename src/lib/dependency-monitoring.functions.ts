import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { isActiveAdminCaller } from "./admin-guard";
import { safeDbMessage } from "./safe-db-error";

export type DependencyReport = {
  repository: string;
  workflow: string;
  run_id: number;
  run_attempt: number;
  head_sha: string;
  event: string;
  scan_status: "complete" | "incomplete";
  incomplete_reasons: string[];
  received_at: string;
};
export type DependencyAdvisory = {
  package: string;
  version: string;
  advisory_id: string;
  severity: "low" | "moderate" | "high" | "critical" | "unknown";
  exposure: "production" | "development" | "unknown";
  patched_version: string | null;
  first_seen_at: string;
  last_seen_at: string;
  notified_at: string | null;
};
export type DependencySummary =
  | { allowed: false }
  | {
      allowed: true;
      latest: DependencyReport | null;
      advisories: DependencyAdvisory[];
      notices_enabled: boolean;
    };

// Admin-only page: active-admin check here, plus the database routine's own reader check.
export const getDependencySummary = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("dependency_monitoring")])
  .handler(async ({ context }): Promise<DependencySummary> => {
    if (!(await isActiveAdminCaller(context, "dependency_monitoring"))) return { allowed: false };
    const db = context.supabase as SupabaseClient;
    const { data, error } = await db.rpc("dependency_monitor_summary");
    if (error) throw new Error(safeDbMessage(error.message, "dependency monitoring"));
    const d = (data ?? {}) as Partial<Extract<DependencySummary, { allowed: true }>>;
    return {
      allowed: true,
      latest: d.latest
        ? (({ counts: _c, ...r }) => r)(d.latest as DependencyReport & { counts?: unknown })
        : null,
      advisories: Array.isArray(d.advisories) ? d.advisories : [],
      notices_enabled: d.notices_enabled === true,
    };
  });
