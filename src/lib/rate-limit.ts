import { typedRpc } from "./typed-rpc";
import { hashApiKey } from "./api-keys";
import { trustedClientIp } from "./analytics";
import { REQUEST_LIMITS } from "./limits";

/** Anonymous limits key on the trusted IP only; a changing user agent must not reset the window. */
export function rateClientKey(headers: Headers): string {
  return trustedClientIp(headers) ?? "untrusted";
}

export type RateTier = "anonymous" | "authenticated" | "api_key";
/** Requests per minute per tier; enforced in the database (`api_rate_hit`). */
export const RATE_LIMITS: Record<RateTier, number> = REQUEST_LIMITS;

export interface RateResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  reset: number;
  /** Set only on a fail-closed fallback: the limiter could not be checked. */
  unavailable?: boolean;
}

export const RATE_MESSAGE = "Too many requests. Please try again later.";

export function rateHeaders(r: RateResult, now = Date.now()): Record<string, string> {
  const h: Record<string, string> = {
    "X-RateLimit-Limit": String(r.limit),
    "X-RateLimit-Remaining": String(r.remaining),
    "X-RateLimit-Reset": String(r.reset),
  };
  if (!r.allowed) h["Retry-After"] = String(Math.max(1, r.reset - Math.floor(now / 1000)));
  return h;
}

export function tooManyRequests(r: RateResult, _lang: string | null): Response {
  return Response.json(
    { error: "rate_limited", message: RATE_MESSAGE },
    { status: 429, headers: { ...rateHeaders(r), "Cache-Control": "no-store" } },
  );
}

/** Server-only: counts the request in the shared database window. Fails open on database errors unless `failClosed`. */
export async function checkRateLimit(
  request: Request,
  endpoint: string,
  tier: RateTier,
  failClosed = false,
): Promise<RateResult> {
  const id =
    tier === "api_key"
      ? (request.headers.get("authorization") ?? "")
      : rateClientKey(request.headers);
  return checkRateLimitKey(id, endpoint, tier, failClosed);
}

/** Same window, for an explicit caller key (signed-in callers pass their account id). Hashed with a daily salt. */
export async function checkRateLimitKey(
  id: string,
  endpoint: string,
  tier: RateTier,
  failClosed = false,
): Promise<RateResult> {
  const fallback: RateResult = {
    allowed: !failClosed,
    limit: RATE_LIMITS[tier],
    remaining: failClosed ? 0 : RATE_LIMITS[tier],
    reset: Math.floor(Date.now() / 60000) * 60 + 60,
    ...(failClosed ? { unavailable: true } : {}),
  };
  try {
    const salt = new Date().toISOString().slice(0, 10);
    const hash = await hashApiKey(`${salt}|${id}`);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await typedRpc(supabaseAdmin, "api_rate_hit", {
      _client: hash,
      _endpoint: endpoint,
      _tier: tier,
    });
    if (error || !data) return fallback;
    return data as unknown as RateResult;
  } catch {
    return fallback;
  }
}

/** 503 for a fail-closed endpoint whose limiter could not be checked. */
export function limiterUnavailable(r: RateResult): Response {
  return Response.json(
    { error: "unavailable", message: "Temporarily unavailable. Please try again later." },
    {
      status: 503,
      headers: { ...rateHeaders({ ...r, allowed: false }), "Cache-Control": "no-store" },
    },
  );
}
