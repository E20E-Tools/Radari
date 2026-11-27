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
 * Which edge sets the visitor address header on this deployment. Only a header the hosting edge
 * overwrites can be trusted; the same header on any other host is whatever the client sent.
 * - `vercel` (Vercel sets `VERCEL=1` at runtime): `x-vercel-forwarded-for`, then `x-real-ip`.
 * - `cloudflare` (Cloudflare Workers runtime): `cf-connecting-ip`.
 * - `none`: no header is trusted; every visitor shares the "untrusted" key.
 * `CLIENT_IP_SOURCE` (`vercel` | `cloudflare` | `none`) names the edge for other hosts, e.g. a Node
 * server behind Cloudflare or the isolated test servers. It never overrides a detected Vercel runtime.
 */
export type ClientIpSource = "vercel" | "cloudflare" | "none";
export function clientIpSource(
  env: Record<string, string | undefined> = typeof process === "undefined" ? {} : process.env,
  userAgent: string | undefined = (globalThis as { navigator?: { userAgent?: string } }).navigator
    ?.userAgent,
): ClientIpSource {
  if (env["VERCEL"]) return "vercel";
  if (userAgent === "Cloudflare-Workers") return "cloudflare";
  const named = env["CLIENT_IP_SOURCE"]?.trim().toLowerCase();
  return named === "vercel" || named === "cloudflare" ? named : "none";
}

const IP_HEADERS: Record<ClientIpSource, readonly string[]> = {
  vercel: ["x-vercel-forwarded-for", "x-real-ip"],
  cloudflare: ["cf-connecting-ip"],
  none: [],
};

/**
 * Visitor address from the hosting edge only (see `clientIpSource`); `x-forwarded-for`,
 * `true-client-ip` and the other platform's header are never read. The first trusted header that is
 * present decides: a list or malformed value gives null rather than falling through to a weaker one.
 * The value is strictly parsed; IPv6 is canonicalised and grouped to its /64 (IPv4-mapped IPv6
 * collapses to the IPv4 address) so equivalent spellings share one key and one visitor cannot rotate
 * addresses inside a /64 to dodge limits.
 */
export function trustedClientIp(
  headers: Headers,
  source: ClientIpSource = clientIpSource(),
): string | null {
  for (const name of IP_HEADERS[source]) {
    const value = headers.get(name);
    if (value === null) continue;
    const raw = value.trim();
    if (!raw || raw.length > 45) return null;
    return ipNetworkKey(raw);
  }
  return null;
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
