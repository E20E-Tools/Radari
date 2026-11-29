import type { FeatureRole } from "./features";

/** The three reads behind a caller's feature audience role (wired to Supabase in features.server.ts). */
export type FeatureRoleReads = {
  /** Supabase Auth's verdict on the token: the verified user id, or null when it is not valid. */
  verifiedUserId(): Promise<string | null>;
  /** The caller's `user_roles.role`, read with the caller's own token (RLS applies). */
  roleOf(userId: string): Promise<string | undefined>;
  /** `is_active_admin` for the caller. */
  activeAdmin(userId: string): Promise<unknown>;
};

/** The `sub` claim of a JWT, unverified; only a hint for which rows to read early. */
export function unverifiedTokenSubject(token: string): string | undefined {
  try {
    const payload = token.split(".")[1];
    if (!payload) return undefined;
    const claims: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    const sub = claims && typeof claims === "object" && "sub" in claims ? claims.sub : undefined;
    return typeof sub === "string" && /^[0-9a-f-]{36}$/i.test(sub) ? sub : undefined;
  } catch {
    return undefined;
  }
}

function roleFrom(role: string | undefined, activeAdmin: () => Promise<unknown>) {
  if (role === "admin") {
    // Only account activity here; ordinary protected operations retain their session-policy checks.
    return activeAdmin().then((active): FeatureRole => (active ? "admin" : "signed_in"));
  }
  return Promise.resolve<FeatureRole>(
    role === "editor" ? "editor" : role === "viewer" ? "viewer" : "signed_in",
  );
}

/**
 * Auth verification, the role row and the admin-activity check used to run one after another.
 * When the token names its subject, read that subject's rows while Auth verifies the token, and
 * use them only when Auth confirms that same user; anything else is a guest, as before.
 */
export async function resolveFeatureRole(
  token: string,
  reads: FeatureRoleReads,
): Promise<FeatureRole> {
  const sub = unverifiedTokenSubject(token);
  if (sub) {
    // Settle the early admin check apart: it was never read for non-admins before, so its failure
    // must only matter (and be thrown, as before) when the caller turns out to be an admin.
    const active = reads.activeAdmin(sub).then(
      (value) => ({ ok: true as const, value }),
      (cause: unknown) => ({ ok: false as const, cause }),
    );
    const [userId, role] = await Promise.all([reads.verifiedUserId(), reads.roleOf(sub)]);
    if (!userId || userId !== sub) return "guest";
    return roleFrom(role, async () => {
      const result = await active;
      if (!result.ok) throw result.cause;
      return result.value;
    });
  }
  const userId = await reads.verifiedUserId();
  if (!userId) return "guest";
  const role = await reads.roleOf(userId);
  return roleFrom(role, () => reads.activeAdmin(userId));
}
