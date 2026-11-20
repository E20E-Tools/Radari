import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertActiveAdmin } from "./admin-guard";
import { executeIdentity, type IdentityClaim } from "./identity-execution";
import { authorizeIdentityMutation } from "./identity-mutation";

export interface AdminActionRow {
  id: string;
  target_user: string;
  requested_by: string;
  action: string;
  new_role: string | null;
  status: string;
  expires_at: string;
  decided_by: string | null;
}
export const listAdminActions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AdminActionRow[]> => {
    await assertActiveAdmin(context);
    const db: SupabaseClient = context.supabase;
    const { data, error } = await db
      .from("admin_account_action_requests")
      .select("id,target_user,requested_by,action,new_role,status,expires_at,decided_by")
      .order("created_at", { ascending: false })
      .limit(50);
    // Staged rollout: no table until the compatible migration has been approved.
    if (error) throw new Error("approval_service_unavailable");
    return (data ?? []) as AdminActionRow[];
  });
export const decideAdminAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) =>
    z
      .object({ id: z.string().uuid(), approve: z.boolean(), retry: z.boolean().default(false) })
      .parse(v),
  )
  .handler(async ({ context, data }) => {
    await assertActiveAdmin(context);
    const db: SupabaseClient = context.supabase;
    if (!data.retry) {
      const { error } = await db.rpc("admin_account_action_decide", {
        _id: data.id,
        _approve: data.approve,
      });
      if (error) return { ok: false, error: "decision_failed" };
    }
    if (!data.approve) return { ok: true };
    const { data: row, error } = await db
      .from("admin_account_action_requests")
      .select("action,status")
      .eq("id", data.id)
      .single();
    if (error || !row) return { ok: false, error: "approval_service_unavailable" };
    if (row.action === "delete") return { ok: true, error: "deletion_disabled" };
    if (row.status === "completed") return { ok: true };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin: SupabaseClient = supabaseAdmin;
    return executeIdentity({
      claim: async () => {
        const r = await admin.rpc("admin_identity_claim", {
          _id: data.id,
          _actor: context.userId,
          _kind: "account",
          _retry: data.retry,
        });
        if (r.error) throw Error("claim_failed");
        return r.data as IdentityClaim;
      },
      apply: async (claim) => {
        if (!claim.target || !claim.token || claim.action !== "suspend") return false;
        await authorizeIdentityMutation(admin, claim.target, "suspend", {
          requestId: data.id,
          token: claim.token,
          actor: context.userId,
        });
        const r = await admin.auth.admin.updateUserById(claim.target, { ban_duration: "876000h" });
        if (r.error) return false;
        const { revokeSessions } = await import("./credentials.server");
        return (await revokeSessions(claim.target)) !== null;
      },
      finish: async (token, success) => {
        const r = await admin.rpc("admin_identity_finish", {
          _id: data.id,
          _token: token,
          _success: success,
          _failure: success ? null : "uncertain",
        });
        if (r.error) throw Error("finish_failed");
      },
    });
  });
