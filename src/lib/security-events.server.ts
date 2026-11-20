/**
 * Server-only security event recorder. Writes through the service-role `security_event_record`
 * function; never throws, never stores raw IPs, tokens, cookies, keys or request bodies.
 */
import { hashApiKey } from "./api-keys";
import { typedRpc } from "./typed-rpc";
import { trustedClientIp } from "./analytics";
import { log } from "./logger";
import { scrubDetails, type SecurityCategory, type SecuritySeverity } from "./security-audit";

/**
 * Hashed network key (IPv4 address or IPv6 /64, via `ip-address.ts`) salted per UTC day,
 * truncated to 16 hex characters. Correlates repeat sources within a day only.
 */
export async function hashedNetwork(headers: Headers, now = new Date()): Promise<string | null> {
  const key = trustedClientIp(headers);
  if (!key) return null;
  const salt = now.toISOString().slice(0, 10);
  return (await hashApiKey(`security|${salt}|${key}`)).slice(0, 16);
}

export function safeRequestId(headers: Headers): string | null {
  const id = headers.get("cf-ray") ?? headers.get("x-request-id") ?? "";
  return /^[A-Za-z0-9._:-]{1,100}$/.test(id) ? id : null;
}

export interface SecurityEventInput {
  category: SecurityCategory;
  severity: SecuritySeverity;
  action: string;
  resource: string;
  trust: "server" | "client_reported";
  details?: string;
  userId?: string | null;
  source?: string;
}

export async function recordSecurityEvent(request: Request, e: SecurityEventInput): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await typedRpc(supabaseAdmin, "security_event_record", {
      _category: e.category,
      _severity: e.severity,
      _action: e.action.slice(0, 80),
      _resource: e.resource.slice(0, 200),
      _request_id: safeRequestId(request.headers),
      _user: e.userId ?? null,
      _ip_hash: await hashedNetwork(request.headers),
      _trust: e.trust,
      _details: scrubDetails(e.details),
      _source: (e.source ?? "server").slice(0, 40),
    });
    if (error) log.warn("security_event_record_failed", { code: "db_error" });
  } catch {
    log.warn("security_event_record_failed", { code: "exception" });
  }
}
