/**
 * Error monitoring: the single redaction + fingerprint layer used before any error is stored
 * or forwarded (server recorder, client ingestion, optional external sink). Pure and browser-safe.
 */
import { z } from "zod";
import { redact } from "./logger";

export const ERROR_CATEGORIES = [
  "frontend",
  "unhandled_rejection",
  "server",
  "api",
  "database",
  "ai_provider",
  "email",
  "webhook",
  "job",
] as const;
export type ErrorCategory = (typeof ERROR_CATEGORIES)[number];
export const ERROR_SEVERITIES = ["low", "medium", "high", "critical"] as const;
export type ErrorSeverity = (typeof ERROR_SEVERITIES)[number];
export const ERROR_STATUSES = ["new", "acknowledged", "resolved", "ignored"] as const;
export type ErrorStatus = (typeof ERROR_STATUSES)[number];
export const ERROR_RETENTION_DAYS = 30;

export const CATEGORY_LABELS: Record<ErrorCategory, string> = {
  frontend: "Browser error",
  unhandled_rejection: "Unhandled promise",
  server: "Server exception",
  api: "API failure",
  database: "Database",
  ai_provider: "AI provider",
  email: "Email delivery",
  webhook: "Webhook",
  job: "Scheduled job",
};

export const LIMITS = { message: 500, stack: 4000, module: 120, frames: 20 } as const;

const KV_SECRET =
  /\b(pass(?:word)?|pwd|secret|token|access_token|refresh_token|id_token|api[_-]?key|apikey|authorization|auth|cookie|session|set-cookie|code|key|signature|sig|credential[s]?)["']?\s*[=:]\s*("[^"]*"|'[^']*'|[^\s&,;"']+)/gi;
const AUTH_HEADER = /\b(authorization|cookie|set-cookie|x-api-key|apikey)\s*:\s*[^\n]*/gi;
const JWT = /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}(?:\.[A-Za-z0-9_-]+)?/g;
const PREFIXED_KEY =
  /\b(?:Bearer\s+)?(?:rk_|sb_secret_|sb_publishable_|sk-|sk_live_|sk_test_|gsk_|re_|ghp_|gho_|github_pat_|xox[abp]-)[A-Za-z0-9_-]{6,}/g;
const BEARER = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const DB_URL = /\b(postgres(?:ql)?|mysql|redis|mongodb(?:\+srv)?):\/\/[^\s'"]+/gi;
const URL_CREDS = /(https?:\/\/)[^\s/@:]+:[^\s/@]+@/gi;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const LONG_HEX = /\b[0-9a-f]{32,}\b/gi;
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const PHONE = /\+?\d[\d\s().-]{8,}\d/g;

/** Strips query strings and fragments from URLs (they carry tokens, emails, search text). */
function stripUrlQueries(s: string): string {
  return s.replace(/(https?:\/\/[^\s?#'"]+)[?#][^\s'")]*/gi, "$1");
}

/** Central text redaction. Order matters: structured secrets first, then generic PII. */
export function redactText(input: unknown, max: number = LIMITS.message): string {
  let s = typeof input === "string" ? input : input == null ? "" : String(input);
  s = s.slice(0, max * 4);
  s = s
    .replace(DB_URL, "$1://[redacted]")
    .replace(URL_CREDS, "$1[redacted]@")
    .replace(AUTH_HEADER, "$1: [redacted]")
    .replace(JWT, "[redacted]")
    .replace(PREFIXED_KEY, "[redacted]")
    .replace(BEARER, "Bearer [redacted]")
    .replace(KV_SECRET, "$1=[redacted]");
  s = stripUrlQueries(s)
    .replace(EMAIL, "[email]")
    .replace(UUID, "[id]")
    .replace(LONG_HEX, "[hex]")
    .replace(IPV4, "[ip]")
    .replace(PHONE, "[number]");
  // Run the shared logger masking last so both layers agree.
  s = String(redact(s));
  return s.replace(/\s+\n/g, "\n").trim().slice(0, max);
}

/** Keeps at most N frames, removes origins/queries so internal hosts and tokens never persist. */
export function sanitizeStack(stack: unknown): string {
  if (typeof stack !== "string" || !stack) return "";
  const lines = stack
    .split("\n")
    .slice(0, LIMITS.frames + 1)
    .map((l) => l.replace(/https?:\/\/[^/\s)]+/gi, "").replace(/\?[^\s:)]*/g, ""));
  return redactText(lines.join("\n"), LIMITS.stack);
}

/** Normalises volatile parts so repeats of the same issue share one fingerprint. */
export function normalizeForFingerprint(message: string): string {
  return message
    .toLowerCase()
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<uuid>")
    .replace(/\[(?:redacted|email|hex|ip|number|id)\]/g, "<x>")
    .replace(/\b\d+(\.\d+)?\b/g, "<n>")
    .replace(/(['"`]).{0,80}?\1/g, "<s>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}

/** First stack frame without line/column numbers (they shift between builds). */
export function topFrame(stack: string): string {
  const line = stack.split("\n").find((l) => /^\s*at\s|@/.test(l)) ?? "";
  return line
    .replace(/:\d+(:\d+)?\)?$/g, "")
    .replace(/-[A-Za-z0-9_]{6,}\.js/g, ".js")
    .trim()
    .slice(0, 200);
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Stable 32-hex fingerprint: category + module + normalised message + top frame. */
export async function errorFingerprint(e: {
  category: ErrorCategory;
  module: string;
  message: string;
  stack?: string;
}): Promise<string> {
  const basis = [
    e.category,
    e.module.toLowerCase().replace(/\/[0-9a-f-]{8,}/g, "/<id>"),
    normalizeForFingerprint(e.message),
    topFrame(e.stack ?? ""),
  ].join("|");
  return (await sha256Hex(basis)).slice(0, 32);
}

/** Route/module names: path only, ids collapsed, no query. */
export function sanitizeModule(input: unknown): string {
  const s = typeof input === "string" ? input : "";
  const path = s.split(/[?#]/)[0] ?? "";
  const cleaned = path
    .replace(/https?:\/\/[^/]+/i, "")
    .replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, "/:id")
    .replace(/\/\d{3,}/g, "/:n")
    .replace(/[^\w/.:$\-[\] ]/g, "")
    .slice(0, LIMITS.module);
  return redactText(cleaned, LIMITS.module) || "unknown";
}

export interface ErrorInput {
  category: ErrorCategory;
  severity: ErrorSeverity;
  module: string;
  message: string;
  stack?: string | undefined;
  requestId?: string | null | undefined;
}

export interface PreparedError {
  fingerprint: string;
  category: ErrorCategory;
  severity: ErrorSeverity;
  module: string;
  message: string;
  stack: string;
  requestId: string | null;
}

/** Everything that is stored or forwarded passes through here. */
export async function prepareError(e: ErrorInput): Promise<PreparedError> {
  const message = redactText(e.message) || "unknown error";
  const stack = sanitizeStack(e.stack);
  const module = sanitizeModule(e.module);
  const requestId =
    e.requestId && /^[A-Za-z0-9._:-]{1,100}$/.test(e.requestId) ? e.requestId : null;
  return {
    fingerprint: await errorFingerprint({ category: e.category, module, message, stack }),
    category: e.category,
    severity: e.severity,
    module,
    message,
    stack,
    requestId,
  };
}

/** Pulls message/stack from anything thrown, including Response objects. */
export function describeThrown(error: unknown): { message: string; stack?: string } {
  if (error instanceof Response) return { message: `Response ${error.status}` };
  if (error instanceof Error) {
    return error.stack
      ? { message: `${error.name}: ${error.message}`, stack: error.stack }
      : { message: `${error.name}: ${error.message}` };
  }
  if (typeof error === "string") return { message: error };
  return { message: "Non-error value thrown" };
}

/** Client report body. Client values are untrusted: category/severity are capped server-side. */
export const MAX_CLIENT_ERROR_BODY = 8_192;
export const clientErrorSchema = z
  .object({
    kind: z.enum(["error", "unhandledrejection", "boundary"]),
    message: z.string().min(1).max(2000),
    stack: z.string().max(8000).optional(),
    route: z.string().max(300),
    version: z.string().max(40).optional(),
  })
  .strict();
export type ClientErrorReport = z.infer<typeof clientErrorSchema>;

export function clientReportToInput(r: ClientErrorReport): ErrorInput {
  return {
    category: r.kind === "unhandledrejection" ? "unhandled_rejection" : "frontend",
    // Browser reports can never claim high/critical severity.
    severity: r.kind === "boundary" ? "medium" : "low",
    module: r.route,
    message: r.message,
    stack: r.stack,
  };
}

export const errorSearchSchema = z
  .object({
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional(),
    severities: z.array(z.enum(ERROR_SEVERITIES)).max(4).optional(),
    categories: z.array(z.enum(ERROR_CATEGORIES)).max(9).optional(),
    statuses: z.array(z.enum(ERROR_STATUSES)).max(4).optional(),
    module: z.string().max(120).optional(),
    environment: z
      .string()
      .regex(/^[a-z0-9_-]{1,20}$/)
      .optional(),
    q: z.string().max(100).optional(),
    id: z.string().uuid().optional(),
    limit: z.number().int().min(1).max(100).default(25),
    offset: z.number().int().min(0).max(5000).default(0),
  })
  .strict();

export interface ErrorGroup {
  id: string;
  fingerprint: string;
  category: ErrorCategory;
  severity: ErrorSeverity;
  environment: string;
  appVersion: string;
  module: string;
  message: string;
  stack: string;
  trust: "server" | "client_reported";
  requestId: string | null;
  occurrences: number;
  firstSeen: string;
  lastSeen: string;
  status: ErrorStatus;
  statusAt: string | null;
}

export function mapErrorGroup(r: Record<string, unknown>): ErrorGroup {
  return {
    id: String(r["id"]),
    fingerprint: String(r["fingerprint"]),
    category: r["category"] as ErrorCategory,
    severity: r["severity"] as ErrorSeverity,
    environment: String(r["environment"] ?? ""),
    appVersion: String(r["app_version"] ?? ""),
    module: String(r["module"] ?? ""),
    message: String(r["message"] ?? ""),
    stack: String(r["stack"] ?? ""),
    trust: r["trust"] === "server" ? "server" : "client_reported",
    requestId: (r["last_request_id"] as string | null) ?? null,
    occurrences: Number(r["occurrences"] ?? 0),
    firstSeen: String(r["first_seen"]),
    lastSeen: String(r["last_seen"]),
    status: r["status"] as ErrorStatus,
    statusAt: (r["status_at"] as string | null) ?? null,
  };
}

export interface ErrorSummary {
  from: string;
  to: string;
  total: number;
  groups: number;
  criticalHigh: number;
  newGroups: number;
  byStatus: Partial<Record<ErrorStatus, number>>;
  byModule: { module: string; count: number }[];
  daily: { day: string; count: number }[];
  frequent: {
    id: string;
    module: string;
    message: string;
    severity: ErrorSeverity;
    status: ErrorStatus;
    count: number;
  }[];
  recentCritical: {
    id: string;
    module: string;
    message: string;
    severity: ErrorSeverity;
    status: ErrorStatus;
    lastSeen: string;
  }[];
  isAdmin: boolean;
}
