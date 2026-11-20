import { checkRateLimitKey, RATE_MESSAGE } from "./rate-limit";

/** Thrown when a signed-in caller exceeds the per-account request window. */
export class RateLimitedError extends Error {
  constructor() {
    super(RATE_MESSAGE);
    this.name = "rate_limited";
  }
}

/**
 * Per-account limit for expensive signed-in actions (100/min, `REQUEST_LIMITS.authenticated`).
 * Keyed on the account, never the network address, so colleagues behind one office IP don't share
 * a window. Fails open like other non-anonymous reads: a limiter outage must not lock admins out.
 */
export async function requireAuthRate(userId: string, action: string): Promise<void> {
  const r = await checkRateLimitKey(`user:${userId}`, action, "authenticated");
  if (!r.allowed) throw new RateLimitedError();
}
