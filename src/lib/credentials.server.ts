import { safeDbMessage } from "./safe-db-error";
import { typedRpc } from "./typed-rpc";
import { sendPasswordReset } from "./email-sender.server";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { maskEmail, type CredentialAction } from "@/lib/credential-guard";
import {
  authorizeIdentityMutation,
  runIdentityMutation,
  type IdentityPermit,
} from "./identity-mutation";

type AdminClient = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];

async function admin(): Promise<AdminClient> {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin;
}

function origin(): string {
  try {
    const h = new Headers(getRequestHeaders() as HeadersInit);
    const o = h.get("origin");
    if (o && /^https?:\/\//.test(o)) return o;
    const host = h.get("x-forwarded-host") ?? h.get("host");
    if (host) return `https://${host}`;
  } catch {
    /* fall through */
  }
  return "";
}

export async function auditCredential(
  actor: string,
  action: string,
  target: string,
  details: string | null,
  outcome = "success",
) {
  const db = await admin();
  const result = await typedRpc(db, "audit_record", {
    _actor: actor,
    _action: action,
    _target: target,
    _outcome: outcome,
    ...(details ? { _details: details } : {}),
  });
  if (result.error) throw new Error("account_audit_unavailable");
}

export async function isAdminTarget(userId: string): Promise<boolean> {
  const db = await admin();
  const [
    { data: role, error: roleError },
    { data: boot, error: bootError },
    { data: history, error: historyError },
  ] = await Promise.all([
    db.from("user_roles").select("role").eq("user_id", userId).eq("role", "admin").maybeSingle(),
    db.from("admin_bootstrap").select("user_id").eq("user_id", userId).maybeSingle(),
    db
      .from("admin_activity")
      .select("details")
      .eq("target", userId)
      .in("action", ["role_update", "role_delete"])
      .gte("created_at", new Date(Date.now() - 7 * 86400000).toISOString())
      .limit(100),
  ]);
  if (roleError || bootError || historyError) throw new Error("credential_protection_unavailable");
  return Boolean(role || boot || history?.some((r) => /^admin( ->|$)/.test(r.details ?? "")));
}

export async function revokeSessions(userId: string): Promise<number | null> {
  const db = await admin();
  const r = await typedRpc(db, "revoke_user_sessions", { _user_id: userId });
  return r.error ? null : Number(r.data ?? 0);
}

/** In-app account notice (English only; the required Arabic column receives the same English text). */
export async function notifyAccount(userId: string, key: string, en: string) {
  const db = await admin();
  const result = await typedRpc(db, "notify_users", {
    _user_ids: [userId],
    _key: key.slice(0, 200),
    _kind: "account_security",
    _item: null,
    _en: en,
    _ar: en,
  });
  if (result.error) throw new Error("account_notification_unavailable");
}

/** Sends the target a password-reset email; the requester never chooses the password. */
export async function sendResetEmail(userId: string, permit?: IdentityPermit): Promise<boolean> {
  const db = await admin();
  await authorizeIdentityMutation(db, userId, "password", permit);
  const { data } = await db.auth.admin.getUserById(userId);
  const email = data?.user?.email;
  if (!email) return false;
  const base = origin();
  return sendPasswordReset({ email, userId }, base ? `${base}/reset-password` : undefined);
}

/** Applies an approved or direct email change, audits it, revokes sessions and notifies the user. */
export async function applyEmailChange(
  actor: string,
  userId: string,
  newEmail: string,
  permit?: IdentityPermit,
) {
  const db = await admin();
  const { data: before, error: readError } = await db.auth.admin.getUserById(userId);
  if (readError) return { ok: false as const, error: "account_lookup_unavailable" };
  if (!before?.user) return { ok: false as const, error: "not_found" };
  const old = before.user.email ?? "";
  return runIdentityMutation({
    authorize: () => authorizeIdentityMutation(db, userId, "email", permit, newEmail),
    apply: async () => {
      const { error } = await db.auth.admin.updateUserById(userId, {
        email: newEmail,
        email_confirm: true,
      });
      return !error;
    },
    revoke: () => revokeSessions(userId),
    record: async () => {
      await auditCredential(
        actor,
        "user.email_change",
        userId,
        `${maskEmail(old)} → ${maskEmail(newEmail)} sessions_revoked`,
      );
      await notifyAccount(
        userId,
        `acct:email:${userId}:${Date.now()}`,
        "Your sign-in email was changed by an administrator.",
      );
    },
  });
}

/** Direct password set (non-admin targets only), audited without the password itself. */
export async function applyPasswordSet(actor: string, userId: string, password: string) {
  const db = await admin();
  return runIdentityMutation({
    authorize: () => authorizeIdentityMutation(db, userId, "password"),
    apply: async () => !(await db.auth.admin.updateUserById(userId, { password })).error,
    revoke: () => revokeSessions(userId),
    record: async () => {
      await auditCredential(actor, "user.password_reset", userId, "set_by_admin sessions_revoked");
      await notifyAccount(
        userId,
        `acct:pw:${userId}:${Date.now()}`,
        "Your password was reset by an administrator.",
      );
    },
  });
}

/** Creates a pending four-eyes request for another admin's credentials. */
export async function createCredentialRequest(
  actor: string,
  target: string,
  action: CredentialAction,
  newEmail: string | null,
) {
  const db = await admin();
  const { error } = await db.from("admin_credential_requests").insert({
    target_user: target,
    requested_by: actor,
    action,
    new_email: action === "email" ? newEmail : null,
  });
  if (error)
    return { ok: false as const, error: safeDbMessage(error.message, "credential_request_failed") };
  await auditCredential(
    actor,
    action === "email" ? "user.email_change" : "user.password_reset",
    target,
    action === "email" ? `requested → ${maskEmail(newEmail)}` : "requested",
    "pending",
  );
  await notifyAccount(
    target,
    `acct:req:${action}:${target}:${Date.now()}`,
    action === "email"
      ? "An administrator requested a change to your sign-in email; another admin must approve it."
      : "An administrator requested a password reset for your account; another admin must approve it.",
  );
  return { ok: true as const, pending: true as const };
}
