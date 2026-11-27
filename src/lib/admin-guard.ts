import type { SupabaseClient } from "@supabase/supabase-js";

/** Server-side admin check via `has_role` as the calling user (RLS applies). Throws "Admins only". */
export async function assertAdmin(ctx: {
  supabase: unknown;
  userId: string;
}): Promise<SupabaseClient> {
  return assertActiveAdmin(ctx, "admin_action");
}

/** Non-throwing variant for handlers that return a result object instead of throwing. */
export async function isActiveAdminCaller(
  ctx: { supabase: unknown; userId: string },
  target: string,
): Promise<boolean> {
  try {
    await assertActiveAdmin(ctx, target);
    return true;
  } catch {
    return false;
  }
}

/**
 * Server-only: requires an active (unsuspended, session-policy-ok) admin whose session is still live
 * in Supabase Auth (a revoked session is refused at once, not when its token expires; review
 * 2026-11-27 L3). Records "admin.denied" otherwise.
 */
export async function assertActiveAdmin(
  ctx: { supabase: unknown; userId: string; accessToken?: string | undefined },
  target = "user_management",
): Promise<SupabaseClient> {
  const db = ctx.supabase as SupabaseClient;
  const deny = async (details?: string) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.rpc("audit_record", {
      _actor: ctx.userId,
      _action: "admin.denied",
      _target: target,
      _outcome: "denied",
      ...(details ? { _details: details } : {}),
    });
    throw new Error("Admins only");
  };
  const { data, error } = await db.rpc("is_active_admin", { _user_id: ctx.userId });
  if (error || !data) return deny();
  const { confirmLiveSession } = await import("./admin-session");
  const session = await confirmLiveSession(db, ctx);
  if (!session.ok) return deny(`session_${session.reason}`);
  return db;
}
