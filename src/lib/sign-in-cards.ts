/** Cards shown in Settings → Sign-in & security. Admin MFA and sign-up domains never depend on the SSO switch. */
export type SignInCard = "readiness" | "sso" | "signup" | "admin-mfa";

export const ADMIN_MFA_ANCHOR = "admin-mfa";

export function signInCards(ssoAllowed: boolean): SignInCard[] {
  return ssoAllowed ? ["readiness", "sso", "signup", "admin-mfa"] : ["signup", "admin-mfa"];
}
