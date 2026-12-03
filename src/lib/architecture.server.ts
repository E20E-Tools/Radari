import type { SupabaseClient } from "@supabase/supabase-js";
import { BUILD_ID } from "./build-id";
import drawnForeignKeys from "../../diagrams/database-schema-fks.json";
import {
  buildSnapshotData,
  compareForeignKeys,
  deploymentInfo,
  driftKey,
  needsFirstRun,
  type ArchitectureSnapshot,
  type SnapshotSource,
} from "./architecture.shared";

/** Server only. Table and catalog come from drizzle/migrations/0167_architecture_snapshots.sql. */
const TABLE = "architecture_snapshots";

export type SnapshotResult =
  | { ok: true; snapshot: ArchitectureSnapshot }
  | { ok: false; error: "not_installed" | "failed" | "exists" };

async function admin(): Promise<SupabaseClient> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as SupabaseClient;
}

export function currentDeploymentId(): string {
  return deploymentInfo(process.env, BUILD_ID).id;
}

/** Reads the catalog with the service role and stores one snapshot. */
export async function takeSnapshot(
  source: SnapshotSource,
  actor: string | null,
): Promise<SnapshotResult> {
  const db = await admin();
  const { data: catalog, error } = await db.rpc("architecture_catalog" as never);
  if (error) return { ok: false, error: missing(error) ? "not_installed" : "failed" };
  const data = buildSnapshotData(catalog, process.env, BUILD_ID);
  const { data: row, error: insertError } = await db
    .from(TABLE as never)
    .insert({ source, deployment_id: data.deployment.id, created_by: actor, data } as never)
    .select("id,created_at,source,deployment_id,data")
    .single();
  if (insertError) {
    // 23505: another request already made this deployment's first-run snapshot.
    if ((insertError as { code?: string }).code === "23505") return { ok: false, error: "exists" };
    return { ok: false, error: missing(insertError) ? "not_installed" : "failed" };
  }
  return { ok: true, snapshot: row as unknown as ArchitectureSnapshot };
}

/** Makes this deployment's first-run snapshot if it has none. Safe to call often. */
export async function ensureFirstRun(): Promise<SnapshotResult | { ok: true; skipped: true }> {
  const db = await admin();
  const id = currentDeploymentId();
  const { data, error } = await db
    .from(TABLE as never)
    .select("id")
    .eq("deployment_id", id)
    .eq("source", "first_run")
    .limit(1);
  if (error) return { ok: false, error: missing(error) ? "not_installed" : "failed" };
  if (!needsFirstRun(null, id, (data ?? []).length > 0)) return { ok: true, skipped: true };
  const made = await takeSnapshot("first_run", null);
  return !made.ok && made.error === "exists" ? { ok: true, skipped: true } : made;
}

/** Manual snapshots this admin made in the last hour (for the rate limit). */
export async function manualSnapshotsLastHour(actor: string): Promise<number | null> {
  const db = await admin();
  const since = new Date(Date.now() - 3_600_000).toISOString();
  const { count, error } = await db
    .from(TABLE as never)
    .select("id", { count: "exact", head: true })
    .eq("source", "manual")
    .eq("created_by", actor)
    .gte("created_at", since);
  return error ? null : (count ?? 0);
}

/** PostgREST / Postgres codes for a missing table or function (migration not applied yet). */
export function missing(error: { code?: string; message?: string } | null): boolean {
  const code = error?.code ?? "";
  return code === "42P01" || code === "42883" || code === "PGRST202" || code === "PGRST205";
}

/**
 * After the monthly snapshot: when the live foreign keys of schema public differ from the drawn
 * diagram, tell active admins in the app. One notice per distinct set of differences (the
 * database skips a repeated key). Needs migration 0168; reports "not_installed" where it is missing.
 */
export async function notifyDrift(
  snapshot: Pick<ArchitectureSnapshot, "data">,
): Promise<{ drift: number; notified: number | "not_installed" | "failed" }> {
  const drift = compareForeignKeys(snapshot.data.foreignKeys ?? [], drawnForeignKeys);
  const count = drift.onlyLive.length + drift.onlyDrawn.length;
  if (count === 0) return { drift: 0, notified: 0 };
  const db = await admin();
  const { data, error } = await db.rpc(
    "architecture_drift_notice" as never,
    {
      _key: driftKey(drift),
      _count: count,
    } as never,
  );
  if (error) return { drift: count, notified: missing(error) ? "not_installed" : "failed" };
  return { drift: count, notified: Number(data) || 0 };
}
