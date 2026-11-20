import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertActiveAdmin } from "@/lib/admin-guard";
import { maskEmail, credentialDecisionError } from "@/lib/credential-guard";
import type { SupabaseClient } from "@supabase/supabase-js";
import { executeIdentity, type IdentityClaim } from "./identity-execution";
import { identityRolloutMode } from "./identity-rollout";

export interface CredentialRequest {
  id: string;
  targetEmail: string;
  requesterEmail: string;
  action: "email" | "password";
  newEmail: string | null;
  createdAt: string;
  expiresAt: string;
  mine: boolean;
  aboutMe: boolean;
}

/** Active admins: pending credential changes for admin accounts (newest first). */
export const listCredentialRequests = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CredentialRequest[]> => {
    await assertActiveAdmin(context, "credential_requests");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin
      .from("admin_credential_requests")
      .update({ status: "expired" })
      .eq("status", "pending")
      .lt("expires_at", new Date().toISOString());
    const { data } = await context.supabase
      .from("admin_credential_requests")
      .select("*")
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(50);
    const rows = data ?? [];
    const ids = [...new Set(rows.flatMap((r) => [r.target_user, r.requested_by]))];
    const emails = new Map<string, string>();
    await Promise.all(
      ids.map(async (id) => {
        const { data: u } = await supabaseAdmin.auth.admin.getUserById(id);
        emails.set(id, u?.user?.email ?? id);
      }),
    );
    return rows.map((r) => ({
      id: r.id,
      targetEmail: emails.get(r.target_user) ?? r.target_user,
      requesterEmail: emails.get(r.requested_by) ?? r.requested_by,
      action: r.action as "email" | "password",
      newEmail: r.new_email,
      createdAt: r.created_at,
      expiresAt: r.expires_at,
      mine: r.requested_by === context.userId,
      aboutMe: r.target_user === context.userId,
    }));
  });

/** A different active admin approves or rejects; approval applies the change and ends the target's sessions. */
export const decideCredentialRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({ id: z.string().uuid(), approve: z.boolean(), retry: z.boolean().default(false) })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ ok: boolean; error?: string }> => {
    await assertActiveAdmin(context, "credential_requests");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const cred = await import("@/lib/credentials.server");
    const rolloutDb: SupabaseClient = supabaseAdmin;
    const rollout = await rolloutDb
      .from("admin_identity_rollout")
      .select("execution_enabled")
      .eq("id", true)
      .maybeSingle();
    const mode = identityRolloutMode(rollout.data, rollout.error);
    if (mode === "unavailable") return { ok: false, error: "approval_service_unavailable" };
    if (data.retry && (!data.approve || mode !== "reserved"))
      return { ok: false, error: "retry_unavailable" };
    if (data.approve && mode === "reserved") {
      const admin: SupabaseClient = supabaseAdmin;
      return executeIdentity({
        claim: async () => {
          const r = await admin.rpc("admin_identity_claim", {
            _id: data.id,
            _actor: context.userId,
            _kind: "credential",
            _retry: data.retry,
          });
          if (r.error) throw new Error("claim_failed");
          return r.data as IdentityClaim;
        },
        apply: async (claim) => {
          if (!claim.target) return false;
          if (claim.action === "email" && claim.newEmail) {
            if (!claim.token) return false;
            const r = await cred.applyEmailChange(context.userId, claim.target, claim.newEmail, {
              requestId: data.id,
              token: claim.token,
              actor: context.userId,
            });
            return r.ok;
          }
          if (claim.action !== "password") return false;
          const revoked = await cred.revokeSessions(claim.target);
          if (revoked === null) return false;
          if (!claim.token) return false;
          return cred.sendResetEmail(claim.target, {
            requestId: data.id,
            token: claim.token,
            actor: context.userId,
          });
        },
        finish: async (token, success) => {
          const r = await admin.rpc("admin_identity_finish", {
            _id: data.id,
            _token: token,
            _success: success,
            _failure: success ? null : "uncertain",
          });
          if (r.error) throw new Error("finish_failed");
        },
      });
    }
    const { data: row, error } = await supabaseAdmin.rpc("credential_request_decide", {
      _id: data.id,
      _actor: context.userId,
      _approve: data.approve,
    });
    if (error || !row) {
      const code = credentialDecisionError(error?.message);
      await cred.auditCredential(
        context.userId,
        "user.credential_decision",
        data.id,
        code ?? "error",
        "denied",
      );
      return { ok: false, error: code ?? "error" };
    }
    const r = row as { target_user: string; action: string; new_email: string | null };
    // Retain the published credential workflow while R03 is staged. Enabling
    // execution requires the compatible deployment described in the runbook.
    if (data.approve) {
      if (r.action === "email" && r.new_email) {
        const result = await cred.applyEmailChange(context.userId, r.target_user, r.new_email);
        return result.ok ? { ok: true } : { ok: false, error: "apply_failed" };
      }
      const revoked = await cred.revokeSessions(r.target_user);
      if (revoked === null) return { ok: false, error: "sessions_failed" };
      const sent = await cred.sendResetEmail(r.target_user);
      await cred.auditCredential(
        context.userId,
        "user.password_reset",
        r.target_user,
        `approved reset_email=${sent ? "sent" : "failed"}`,
        sent ? "success" : "failed",
      );
      await cred.notifyAccount(
        r.target_user,
        `acct:pwapproved:${data.id}`,
        "A password reset for your account was approved. Check your email for the reset link.",
      );
      return sent ? { ok: true } : { ok: false, error: "email_failed" };
    }
    await cred.auditCredential(
      context.userId,
      "user.credential_rejected",
      r.target_user,
      r.action === "email" ? `email → ${maskEmail(r.new_email)}` : "password",
    );
    return { ok: true };
  });
