/** Deadline for Auth calls (token claims / JWKS) when the caller passed no signal of its own. */
export const AUTH_FETCH_TIMEOUT_MS = 10_000;

/**
 * Only Supabase Auth calls (`/auth/v1/…`) get the deadline (review 2026-11-27 L2): a slow Auth or
 * JWKS answer must not hold every server function until the platform timeout. Database calls keep
 * no client deadline on purpose: aborting a long write (an import, a replace) leaves the server
 * finishing a transaction the caller already reported as failed.
 */
export function authCallSignal(
  input: RequestInfo | URL,
  signal: AbortSignal | null | undefined,
  timeoutMs = AUTH_FETCH_TIMEOUT_MS,
): AbortSignal | undefined {
  if (signal) return signal;
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  try {
    return new URL(raw).pathname.startsWith("/auth/v1/")
      ? AbortSignal.timeout(timeoutMs)
      : undefined;
  } catch {
    return undefined;
  }
}
