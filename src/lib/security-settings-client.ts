import { supabase } from "@/integrations/supabase/client";
import { typedRpc, type RpcName, type RpcArgsParam } from "./typed-rpc";
import type { Json } from "@/integrations/supabase/types";

/** Security keys that only change through the protected database functions. */
export const SECURITY_KEYS = [
  "ssoEnabled",
  "ssoDomain",
  "allowedDomains",
  "ssoEnforced",
  "requireAdminMfa",
  "signupMode",
] as const;
export type SecurityKey = (typeof SECURITY_KEYS)[number];
export type SecurityChanges = Partial<Record<SecurityKey, unknown>>;

export type PendingSecurityReview = {
  id: string;
  mine: boolean;
  changes: SecurityChanges;
  reason: string;
  status: "pending" | "approved";
  base_version: string;
  expires_at: string;
};

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Only the security keys whose value actually changed. */
export function securityChanges(
  current: Record<string, unknown>,
  draft: SecurityChanges,
): SecurityChanges {
  const out: SecurityChanges = {};
  for (const k of SECURITY_KEYS) if (k in draft && !same(current[k], draft[k])) out[k] = draft[k];
  return out;
}

const signupRank = (v: Record<string, unknown>) =>
  v["signupMode"] === "open" ? 2 : v["signupMode"] === "allowed_domains" ? 1 : 0;

/** Mirrors security_settings_weakens: these need an independent second admin. */
export function weakensSecurity(
  current: Record<string, unknown>,
  changes: SecurityChanges,
): boolean {
  const next = { ...current, ...changes };
  if (current["requireAdminMfa"] === true && next["requireAdminMfa"] !== true) return true;
  if (signupRank(next) > signupRank(current)) return true;
  if (signupRank(next) === 1) {
    const before = Array.isArray(current["allowedDomains"]) ? current["allowedDomains"] : [];
    const after = Array.isArray(next["allowedDomains"]) ? next["allowedDomains"] : [];
    if (after.some((d) => !before.includes(d))) return true;
  }
  return false;
}

export const MIN_REASON = 5;
export const reasonOk = (r: string) => r.trim().length >= MIN_REASON;

type DbError = { code?: string; message?: string } | null | undefined;

/** True when the protected functions are not installed on this backend yet. */
export function protectedPathMissing(e: DbError): boolean {
  return !!e && (e.code === "PGRST202" || e.code === "42883");
}

const MESSAGES: Record<string, string> = {
  reason_required: `Enter a reason of at least ${MIN_REASON} characters.`,
  version_conflict: "Settings changed elsewhere. Reload and try again.",
  independent_review_required:
    "This change weakens security and needs approval from another admin.",
  self_review_forbidden: "You can't approve your own request.",
  review_unavailable: "This request is no longer pending or has expired.",
  sso_not_ready: "SSO can't be enforced until SSO is set up and a password admin exists.",
  mfa_required: "Sign in with two-step verification to change security settings.",
  not_authorized: "Only active admins can change security settings.",
  invalid_changes: "One of the values is not valid.",
  security_settings_protected: "Security settings must be saved through the protected path.",
};

export function securityErrorMessage(e: DbError): string {
  const msg = e?.message ?? "";
  for (const [code, text] of Object.entries(MESSAGES)) if (msg.includes(code)) return text;
  return "Not saved. Please try again.";
}

const rpc = <F extends RpcName>(fn: F, ...args: RpcArgsParam<F>) => typedRpc(supabase, fn, ...args);

export async function settingsVersion(): Promise<string | null> {
  const { data } = await supabase
    .from("radar_config")
    .select("updated_at")
    .eq("key", "settings")
    .maybeSingle();
  return data?.updated_at ?? null;
}

export const applySecurityChanges = (
  changes: SecurityChanges,
  reason: string,
  expected: string,
  review: string | null = null,
) =>
  rpc("security_settings_update", {
    _changes: changes as Json,
    _reason: reason.trim(),
    _expected: expected,
    _review: review,
  });

export const requestSecurityChanges = (
  changes: SecurityChanges,
  reason: string,
  expected: string,
) =>
  rpc("security_settings_request", {
    _changes: changes as Json,
    _reason: reason.trim(),
    _expected: expected,
  });

export const reviewSecurityChanges = (id: string, approve: boolean, reason: string) =>
  rpc("security_settings_review", { _id: id, _approve: approve, _reason: reason.trim() });

export async function listSecurityReviews(): Promise<{
  rows: PendingSecurityReview[];
  missing: boolean;
  error: DbError;
}> {
  const { data, error } = await rpc("security_settings_pending");
  if (protectedPathMissing(error)) return { rows: [], missing: true, error: null };
  return { rows: (data as unknown as PendingSecurityReview[]) ?? [], missing: false, error };
}
