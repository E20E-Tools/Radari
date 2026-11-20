import type { SupabaseClient } from "@supabase/supabase-js";
/** Temporary typed boundary for uninstalled candidate RPCs; generated database types stay untouched. */
export async function requestWorkspaceRpc(
  db: SupabaseClient,
  name: string,
  args?: Record<string, unknown>,
): Promise<{ data: unknown; error: { code?: string; message: string } | null }> {
  // loose-rpc: request_workspace_* functions are staged (uninstalled) and absent from generated types.
  return await db.rpc(name, args);
}
