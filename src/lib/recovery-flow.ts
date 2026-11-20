/** Emergency admin sign-in flow with injectable dependencies (tested without a network). */

export const RECOVERY_LIMITS = {
  perWindow: 5,
  windowMinutes: 15,
  alertAfterFailures: 3,
  alertWindowMinutes: 60,
  minDenyMs: 400,
} as const;

export const RECOVERY_RATE_MESSAGE = "Too many attempts. Try again later.";

export type RecoveryResult =
  | { ok: true; access_token: string; refresh_token: string }
  | { ok: false; error: "denied" }
  | { ok: false; error: "rate_limited"; message: typeof RECOVERY_RATE_MESSAGE };

export interface RecoveryDeps {
  /** Counts one attempt for a scope; throws or returns null when the limiter is unavailable. */
  hit: (scope: "ip" | "email") => Promise<{ allowed: boolean } | null>;
  signIn: () => Promise<{
    userId: string;
    banned: boolean;
    access_token: string;
    refresh_token: string;
  } | null>;
  signOut: () => Promise<void>;
  eligible: (userId: string) => Promise<boolean>;
  log: (actor: string | null, outcome: string, why: string) => Promise<void>;
  /** Failed attempts for this email in the alert window (after this one was logged). */
  recentFailures: () => Promise<number>;
  alertAdmins: (failures: number) => Promise<void>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

export async function runRecovery(
  deps: RecoveryDeps,
  input: { email: string; password: string },
): Promise<RecoveryResult> {
  const started = deps.now();
  const deny = async (
    actor: string | null,
    why: string,
    failed: boolean,
  ): Promise<RecoveryResult> => {
    await deps.log(actor, "denied", why);
    if (failed) {
      const n = await deps.recentFailures().catch(() => 0);
      if (n >= RECOVERY_LIMITS.alertAfterFailures) await deps.alertAdmins(n).catch(() => undefined);
    }
    const wait = RECOVERY_LIMITS.minDenyMs - (deps.now() - started);
    if (wait > 0) await deps.sleep(wait);
    return { ok: false, error: "denied" };
  };
  if (!input.email || !input.password) return deny(null, "missing credentials", false);

  let ip: { allowed: boolean } | null = null;
  let em: { allowed: boolean } | null = null;
  try {
    [ip, em] = await Promise.all([deps.hit("ip"), deps.hit("email")]);
  } catch {
    ip = null;
  }
  if (!ip || !em) return deny(null, "limiter_unavailable", false);
  if (!ip.allowed || !em.allowed) {
    await deps.log(null, "denied", `rate_limited ${!ip.allowed ? "ip" : "email"}`);
    const wait = RECOVERY_LIMITS.minDenyMs - (deps.now() - started);
    if (wait > 0) await deps.sleep(wait);
    return { ok: false, error: "rate_limited", message: RECOVERY_RATE_MESSAGE };
  }

  const s = await deps.signIn().catch(() => null);
  if (!s) return deny(null, "bad credentials", true);
  const ok = !s.banned && (await deps.eligible(s.userId).catch(() => false));
  if (!ok) {
    await deps.signOut().catch(() => undefined);
    return deny(s.userId, "not an active admin", true);
  }
  await deps.log(s.userId, "success", "password ok, MFA pending");
  return { ok: true, access_token: s.access_token, refresh_token: s.refresh_token };
}
