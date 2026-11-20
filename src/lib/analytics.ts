import { z } from "zod";
import { ipNetworkKey } from "./ip-address";

export const MAX_TRACK_BODY = 1024;

export const trackBodySchema = z
  .object({
    kind: z.enum(["view", "search", "tech"]),
    query: z.string().trim().min(1).max(200).optional(),
    /** Search only: how many technologies matched (0 feeds the unmet-search report). */
    results: z.number().int().min(0).max(100000).optional(),
  })
  .strict()
  .refine((b) => (b.kind !== "view") === Boolean(b.query), {
    message: "query only for search/tech",
  })
  .refine((b) => b.kind !== "tech" || (b.query?.length ?? 0) <= 120, {
    message: "item id too long",
  })
  .refine((b) => b.results === undefined || b.kind === "search", {
    message: "results only for search",
  });

export type TrackBody = z.infer<typeof trackBodySchema>;

/** Validates a raw tracking body; never trusts browser-supplied identifiers (extra fields are rejected). */
export function parseTrackBody(raw: string): TrackBody | null {
  if (!raw || raw.length > MAX_TRACK_BODY) return null;
  try {
    const r = trackBodySchema.safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

/**
 * Visitor address from the hosting network only. On Cloudflare Workers `cf-connecting-ip` is set by
 * the edge and always overwrites any client-supplied value; `x-forwarded-for` / `x-real-ip` /
 * `true-client-ip` are client-controlled and never read. The value is strictly parsed; IPv6 is
 * canonicalised and grouped to its /64 (IPv4-mapped IPv6 collapses to the IPv4 address) so equivalent
 * spellings share one key and one visitor cannot rotate addresses inside a /64 to dodge limits.
 */
export function trustedClientIp(headers: Headers): string | null {
  const raw = headers.get("cf-connecting-ip")?.trim() ?? "";
  if (!raw || raw.length > 45) return null;
  return ipNetworkKey(raw);
}

/** Raw client key (trusted IP + user agent). Hashed with a daily server salt in the database; never stored as-is. */
export function clientKey(headers: Headers): string {
  const ip = trustedClientIp(headers) ?? "untrusted";
  return `${ip}|${(headers.get("user-agent") ?? "").slice(0, 300)}`;
}

/**
 * Rejects cross-site posts. A present Origin must match the request origin exactly (scheme, host and
 * port); "null" and malformed origins are refused. A missing Origin (server/curl) is allowed because
 * browsers always send one on cross-origin POSTs; such requests stay rate limited in the database.
 */
export function isAllowedOrigin(headers: Headers, requestUrl: string): boolean {
  if (headers.get("sec-fetch-site") === "cross-site") return false;
  const origin = headers.get("origin");
  if (origin === null) return true;
  try {
    const o = new URL(origin);
    if (o.origin === "null" || origin.trim() !== o.origin) return false;
    return o.origin === new URL(requestUrl).origin;
  } catch {
    return false;
  }
}

export const statusCode: Record<string, number> = {
  accepted: 202,
  duplicate: 202,
  throttled: 429,
  rejected: 400,
};
