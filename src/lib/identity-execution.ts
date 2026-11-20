export interface IdentityClaim {
  completed?: boolean;
  token?: string;
  target?: string;
  action?: string;
  newEmail?: string | null;
}
export interface IdentityExecutor {
  claim(): Promise<IdentityClaim>;
  apply(claim: IdentityClaim): Promise<boolean>;
  finish(token: string, success: boolean): Promise<void>;
}
/** Never applies after a failed claim or reports success before durable completion. */
export async function executeIdentity(
  job: IdentityExecutor,
): Promise<{ ok: boolean; error?: string }> {
  let claim: IdentityClaim;
  try {
    claim = await job.claim();
  } catch {
    return { ok: false, error: "claim_failed" };
  }
  if (claim.completed) return { ok: true };
  if (!claim.token || !claim.target) return { ok: false, error: "invalid_claim" };
  let success = false;
  try {
    success = await job.apply(claim);
  } catch {
    /* uncertain external state remains reserved */
  }
  try {
    await job.finish(claim.token, success);
  } catch {
    return { ok: false, error: "completion_uncertain" };
  }
  return success ? { ok: true } : { ok: false, error: "apply_failed" };
}
