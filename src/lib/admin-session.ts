/**
 * Live-session check for admin-only server functions (review 2026-11-27 L3).
 *
 * The middleware verifies the access token locally (`getClaims`), which is fast but cannot see a
 * session that was revoked after the token was issued: an admin signed out everywhere, or whose
 * password an admin reset (which revokes sessions), would keep admin access until the token
 * expires. Admin actions therefore also ask Supabase Auth (`getUser`), which refuses a token whose
 * session no longer exists. Other server functions keep the local check only; suspension is still
 * enforced in SQL for everyone.
 */
export type SessionCheck =
  { ok: true } | { ok: false; reason: "no_token" | "revoked" | "mismatch" };

interface AuthCapable {
  auth: {
    getUser(jwt: string): PromiseLike<{ data: { user: { id: string } | null }; error: unknown }>;
  };
}

export async function confirmLiveSession(
  db: unknown,
  ctx: { userId: string; accessToken?: string | undefined },
): Promise<SessionCheck> {
  const token = ctx.accessToken;
  // Fail closed: an admin action without the caller's token cannot prove the session is live.
  if (!token) return { ok: false, reason: "no_token" };
  try {
    const { data, error } = await (db as AuthCapable).auth.getUser(token);
    if (error || !data?.user) return { ok: false, reason: "revoked" };
    return data.user.id === ctx.userId ? { ok: true } : { ok: false, reason: "mismatch" };
  } catch {
    return { ok: false, reason: "revoked" };
  }
}
