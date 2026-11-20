/** Security Audit Dashboard: shared types, labels and bounded filter rules (no network, no secrets). */
import { z } from "zod";

export const SECURITY_CATEGORIES = [
  "unauthorized",
  "permission_denied",
  "rate_limit",
  "ai_security",
  "admin_change",
  "auth",
  "origin_rejected",
  "csp_violation",
  "suspicious",
] as const;
export type SecurityCategory = (typeof SECURITY_CATEGORIES)[number];

export const SECURITY_SEVERITIES = ["info", "low", "medium", "high", "critical"] as const;
export type SecuritySeverity = (typeof SECURITY_SEVERITIES)[number];

export const CATEGORY_LABELS: Record<SecurityCategory, string> = {
  unauthorized: "Unauthorized attempt",
  permission_denied: "Permission denied",
  rate_limit: "Rate limit",
  ai_security: "AI security",
  admin_change: "Sensitive admin change",
  auth: "Sign-in activity",
  origin_rejected: "Rejected origin",
  csp_violation: "Script policy report",
  suspicious: "Suspicious activity",
};

/** Matches the database bounds in `security_events_search`; the database re-clamps regardless. */
export const PAGE_SIZE_MAX = 100;
export const OFFSET_MAX = 10_000;
export const RANGE_DAYS_MAX = 366;
export const RETENTION_DAYS = 180;

const isoDate = z.string().datetime({ offset: true }).max(40);
export const securitySearchSchema = z
  .object({
    from: isoDate.optional(),
    to: isoDate.optional(),
    categories: z.array(z.enum(SECURITY_CATEGORIES)).max(SECURITY_CATEGORIES.length).optional(),
    severities: z.array(z.enum(SECURITY_SEVERITIES)).max(SECURITY_SEVERITIES.length).optional(),
    userId: z.string().uuid().optional(),
    resource: z.string().trim().max(200).optional(),
    q: z.string().trim().max(100).optional(),
    eventId: z
      .string()
      .max(120)
      .regex(/^[a-z]{2}:[A-Za-z0-9-]{1,100}$/)
      .optional(),
    limit: z.number().int().min(1).max(PAGE_SIZE_MAX).default(50),
    offset: z.number().int().min(0).max(OFFSET_MAX).default(0),
  })
  .strict();
export type SecuritySearch = z.input<typeof securitySearchSchema>;

export const securityRangeSchema = z
  .object({ from: isoDate.optional(), to: isoDate.optional() })
  .strict();

export interface SecurityEvent {
  eventId: string;
  occurredAt: string;
  category: SecurityCategory;
  severity: SecuritySeverity;
  action: string;
  resource: string;
  requestId: string | null;
  userId: string | null;
  actor: string | null;
  ipHash: string | null;
  source: string;
  trust: "server" | "client_reported" | "derived";
  details: string;
}

export interface SecuritySummary {
  from: string;
  to: string;
  total: number;
  byCategory: Partial<Record<SecurityCategory, number>>;
  bySeverity: Partial<Record<SecuritySeverity, number>>;
  unauthorized: number;
  suspicious: number;
  /** Always null: failed password sign-ins are not exposed to the app (see docs/SECURITY-AUDIT.md). */
  failedLogins: number | null;
  authSource: "auth_audit" | "auth_users" | "none";
  daily: { day: string; count: number }[];
  topResources: { resource: string; count: number }[];
  recentCritical: {
    eventId: string;
    occurredAt: string;
    category: SecurityCategory;
    severity: SecuritySeverity;
    action: string;
    resource: string;
    requestId: string | null;
    actor: string | null;
  }[];
}

/** Display-side email mask; the database already masks for non-admin viewers. */
export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const at = email.indexOf("@");
  if (at < 1) return "***";
  return `${email[0]}***@${email.slice(at + 1)}`;
}

/** Strips anything that looks like a credential before it can reach an event's details. */
export function scrubDetails(text: string | null | undefined, max = 500): string {
  return String(text ?? "")
    .replace(
      /\b(bearer\s+)?(rk_|sb_secret_|sb_publishable_|sk-|gsk_|eyJ)[\w.-]{6,}/gi,
      "[redacted]",
    )
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, (m) => maskEmail(m) ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .slice(0, max);
}

export function mapEvent(r: Record<string, unknown>): SecurityEvent {
  return {
    eventId: String(r["event_id"]),
    occurredAt: String(r["occurred_at"]),
    category: r["category"] as SecurityCategory,
    severity: r["severity"] as SecuritySeverity,
    action: String(r["action"] ?? ""),
    resource: String(r["resource"] ?? ""),
    requestId: (r["request_id"] as string | null) ?? null,
    userId: (r["user_id"] as string | null) ?? null,
    actor: (r["actor"] as string | null) ?? null,
    ipHash: (r["ip_hash"] as string | null) ?? null,
    source: String(r["source"] ?? ""),
    trust: (r["trust"] as SecurityEvent["trust"]) ?? "server",
    details: String(r["details"] ?? ""),
  };
}
