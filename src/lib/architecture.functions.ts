import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertActiveAdmin } from "./admin-guard";
import {
  ARCHITECTURE_LIMITS,
  snapshotSummary,
  type ArchitectureSnapshot,
} from "./architecture.shared";

export interface ArchitectureView {
  /** False where migration 0167_architecture_snapshots is not applied (e.g. an older database). */
  installed: boolean;
  latest: ArchitectureSnapshot | null;
  /** Newest first; counts are for schema public. */
  history: {
    id: string;
    created_at: string;
    source: string;
    tables: number;
    rows: number;
    foreignKeys: number;
  }[];
  deploymentId: string;
  /** Whether "Rebuild code diagrams" can start the GitHub workflow (token present). */
  rebuildAvailable: boolean;
}

const COLUMNS = "id,created_at,source,deployment_id,data";

async function audit(actor: string, action: string, outcome: string, details?: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  await supabaseAdmin.rpc("audit_record", {
    _actor: actor,
    _action: action,
    _target: "architecture",
    _outcome: outcome,
    ...(details ? { _details: details } : {}),
  });
}

/** Opening the tab: makes this deployment's first-run snapshot if needed, then reads as the admin. */
export const getArchitecture = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ArchitectureView> => {
    await assertActiveAdmin(context, "architecture");
    const { ensureFirstRun, currentDeploymentId, missing } = await import("./architecture.server");
    const { diagramsRebuildConfigured } = await import("./architecture-rebuild.server");
    const first = await ensureFirstRun();
    const base = {
      deploymentId: currentDeploymentId(),
      rebuildAvailable: diagramsRebuildConfigured(),
    };
    if (!first.ok && first.error === "not_installed")
      return { ...base, installed: false, latest: null, history: [] };
    const db: SupabaseClient = context.supabase;
    const { data, error } = await db
      .from("architecture_snapshots" as never)
      .select(COLUMNS)
      .order("created_at", { ascending: false })
      .limit(24);
    if (error) {
      if (missing(error)) return { ...base, installed: false, latest: null, history: [] };
      throw new Error("architecture_unavailable");
    }
    const rows = (data ?? []) as unknown as ArchitectureSnapshot[];
    return {
      ...base,
      installed: true,
      latest: rows[0] ?? null,
      history: rows.map((r) => ({
        id: r.id,
        created_at: r.created_at,
        source: r.source,
        ...snapshotSummary(r.data),
      })),
    };
  });

/** "Update now": one manual snapshot, at most ARCHITECTURE_LIMITS.manualPerHour per admin. */
export const refreshArchitecture = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertActiveAdmin(context, "architecture");
    const { takeSnapshot, manualSnapshotsLastHour } = await import("./architecture.server");
    const recent = await manualSnapshotsLastHour(context.userId);
    if (recent === null) return { ok: false as const, error: "not_installed" as const };
    if (recent >= ARCHITECTURE_LIMITS.manualPerHour)
      return { ok: false as const, error: "rate_limited" as const };
    const made = await takeSnapshot("manual", context.userId);
    await audit(context.userId, "architecture.snapshot", made.ok ? "success" : "failed");
    return made.ok
      ? { ok: true as const, at: made.snapshot.created_at }
      : { ok: false as const, error: made.error };
  });

/** "Rebuild code diagrams": starts the GitHub workflow; needs GITHUB_DIAGRAMS_TOKEN. */
export const rebuildDiagrams = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertActiveAdmin(context, "architecture");
    const { diagramsRebuildConfigured, dispatchDiagramsWorkflow, rebuildsLastHour } =
      await import("./architecture-rebuild.server");
    if (!diagramsRebuildConfigured())
      return { ok: false as const, error: "not_configured" as const };
    const recent = await rebuildsLastHour(context.userId);
    if (recent === null || recent >= ARCHITECTURE_LIMITS.rebuildPerHour)
      return { ok: false as const, error: "rate_limited" as const };
    const result = await dispatchDiagramsWorkflow();
    await audit(
      context.userId,
      "architecture.rebuild",
      result.ok ? "success" : "failed",
      result.ok ? undefined : result.error,
    );
    return result;
  });
