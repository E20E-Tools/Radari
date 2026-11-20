import type { SupabaseClient } from "@supabase/supabase-js";
import { identityRolloutMode } from "./identity-rollout";

export interface IdentityPermit {
  requestId: string;
  token: string;
  actor: string;
}

/** Legacy compatibility is not serialization: enabled rollout requires a durable claim. */
export async function authorizeIdentityMutation(
  db: SupabaseClient,
  target: string | null,
  action: string,
  permit?: IdentityPermit,
  newEmail?: string,
): Promise<void> {
  if (permit) {
    const result = await db.rpc("admin_identity_authorize", {
      _id: permit.requestId,
      _token: permit.token,
      _actor: permit.actor,
      _target: target,
      _action: action,
      _email: newEmail ?? null,
    });
    if (result.error || result.data !== true) throw new Error("identity_execution_unavailable");
    return;
  }
  const rollout = await db
    .from("admin_identity_rollout")
    .select("execution_enabled")
    .eq("id", true)
    .maybeSingle();
  const mode = identityRolloutMode(rollout.data, rollout.error);
  if (mode !== "legacy")
    throw new Error(
      mode === "reserved" ? "reserved_execution_required" : "approval_service_unavailable",
    );
}

/** No success after partial Auth/session/audit effects; never automatically compensates or retries. */
export async function runIdentityMutation(job: {
  authorize(): Promise<void>;
  apply(): Promise<boolean>;
  revoke(): Promise<number | null>;
  record(): Promise<void>;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    await job.authorize();
  } catch {
    return { ok: false, error: "identity_execution_unavailable" };
  }
  try {
    if (!(await job.apply())) return { ok: false, error: "operator_review_required" };
    if ((await job.revoke()) === null) return { ok: false, error: "operator_review_required" };
    await job.record();
    return { ok: true };
  } catch {
    return { ok: false, error: "operator_review_required" };
  }
}
