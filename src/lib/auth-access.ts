/** Pure helpers for sign-in access rules: domains, SSO readiness and MFA policy. */

export const DOMAIN_RE =
  /^(?=.{3,120}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

export function normalizeDomain(d: string): string {
  return d.trim().toLowerCase().replace(/^@/, "");
}

export function isValidDomain(d: string): boolean {
  return DOMAIN_RE.test(normalizeDomain(d));
}

/** Parses a comma/space/newline separated list into unique valid domains. */
export function parseDomains(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\s,;]+/)
        .map(normalizeDomain)
        .filter(isValidDomain),
    ),
  ];
}

/** Exact-domain match of an email; rejects look-alikes such as a@company.com.evil.io or a@evilcompany.com. */
export function emailDomain(email: string): string | null {
  const e = email.trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at < 1 || at !== e.indexOf("@")) return null;
  const d = e.slice(at + 1);
  return isValidDomain(d) ? d : null;
}

export function isEmailAllowed(email: string, allowed: string[] | undefined): boolean {
  const d = emailDomain(email);
  if (!d) return false;
  if (!allowed || allowed.length === 0) return true;
  return allowed.includes(d);
}

/** Only same-app paths from the fixed list are accepted after sign-in. */
const SAFE_PATHS = ["/", "/manage", "/technologies", "/requests"] as const;
export type SafePath = (typeof SAFE_PATHS)[number];
export function safeRedirect(to: unknown): SafePath | undefined {
  return typeof to === "string" && (SAFE_PATHS as readonly string[]).includes(to)
    ? (to as SafePath)
    : undefined;
}

/** Destination uses loaded capabilities; a redirect never grants Settings access. */
export function signInDestination(to: unknown, canEdit: boolean): SafePath {
  const safe = safeRedirect(to);
  if (safe === "/manage" && !canEdit) return "/";
  return safe ?? (canEdit ? "/manage" : "/");
}

export function passwordSignInMessage(
  error: { status?: number | undefined; code?: string | undefined } | null,
): string | null {
  if (!error) return null;
  return error.status === 429 ||
    error.code === "over_request_rate_limit" ||
    error.code === "over_email_send_rate_limit"
    ? "Too many sign-in attempts. Please try again later."
    : "Email or password is incorrect";
}

/** True only when the session was really issued by an SSO identity provider. */
export function isSsoSession(provider: unknown, providers?: unknown): boolean {
  const list = [provider, ...(Array.isArray(providers) ? providers : [])];
  return list.some((p) => typeof p === "string" && p.startsWith("sso"));
}

export interface SsoReadiness {
  domainSaved: boolean;
  enabled: boolean;
  realSignIn: boolean;
  breakGlass: boolean;
}

export function ssoStatus(r: SsoReadiness): "off" | "not_verified" | "verified" {
  if (!r.enabled || !r.domainSaved) return "off";
  return r.realSignIn ? "verified" : "not_verified";
}

/** SSO enforcement is refused unless SSO is verified and a password break-glass admin exists. */
export function canEnforceSso(r: SsoReadiness): boolean {
  return ssoStatus(r) === "verified" && r.breakGlass;
}

/** Admins must complete a second factor when the policy is on. */
export function needsMfa(opts: {
  policy: boolean;
  isAdmin: boolean;
  aal: string | null | undefined;
}): boolean {
  return opts.policy && opts.isAdmin && opts.aal !== "aal2";
}
