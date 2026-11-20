/** Pure rules for admin credential changes (four-eyes) and audit masking. */

export type CredentialAction = "email" | "password";
export type CredentialPath = "direct" | "pending";

/** Masks an email for audit logs: "alice@x.com" → "a***@x.com". */
export function maskEmail(email: string | null | undefined): string {
  const e = String(email ?? "").trim();
  const at = e.lastIndexOf("@");
  if (at < 1) return "***";
  return `${e[0]}***${e.slice(at)}`;
}

/** Another admin's email/password goes to a pending request; everyone else changes directly. */
export function credentialPath(o: {
  callerId: string;
  targetId: string;
  targetIsAdmin: boolean;
  action?: "email" | "password";
}): CredentialPath {
  // Owner decision (2026-11-12): admins set passwords directly (audited, sessions revoked).
  if (o.action === "password") return "direct";
  return o.targetIsAdmin && o.targetId !== o.callerId ? "pending" : "direct";
}

export type DecideError = "self" | "expired" | "not_pending" | "forbidden" | null;

/** Only reviewed denial codes cross the server boundary; raw database errors stay private. */
export function credentialDecisionError(message: string | null | undefined): string {
  return (
    /\b(execution_reserved|reserved_execution_required|rollout_unavailable|requester_inactive|invalid_decision|self|expired|not_pending|forbidden|not_found)\b/.exec(
      message ?? "",
    )?.[1] ?? "error"
  );
}

/** Mirrors the database check in credential_request_decide (the database is authoritative). */
export function canDecide(
  r: { requested_by: string; target_user: string; status: string; expires_at: string },
  actorId: string,
  actorIsActiveAdmin: boolean,
  now = Date.now(),
): DecideError {
  if (r.status !== "pending") return "not_pending";
  if (new Date(r.expires_at).getTime() <= now) return "expired";
  if (actorId === r.requested_by || actorId === r.target_user) return "self";
  if (!actorIsActiveAdmin) return "forbidden";
  return null;
}
