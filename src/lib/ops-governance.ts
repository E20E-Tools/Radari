// Pure rules that turn governance/health numbers from the database into ok / warn / bad signals.
export type Signal = "ok" | "warn" | "bad";

export interface SecurityOverview {
  admins: number;
  admins_active: number;
  admins_without_mfa: number;
  editors: number;
  viewers: number;
  suspended: number;
  tables_without_rls: string[];
  anon_writable_tables: string[];
  anon_executable_definer_functions: number;
  approved_only: boolean;
  public_adr_leaks: number;
  unreviewed_sensitive_changes: number;
  untrusted_admin_events_7d: number;
}

export interface OpsHealth {
  ai_ok_24h: number;
  ai_failed_24h: number;
  ai_last_error: { at: string; code: string } | null;
  ai_errors_24h?: { code: string; kind: string; n: number; last_at: string }[];
  outbox_pending: number;
  outbox_failing: number;
  last_monthly_review: string | null;
  last_snapshot: string | null;
  last_edition: string | null;
  oldest_raw_event: string | null;
  raw_events: number;
  last_item_change: string | null;
  items: number;
  public_items: number;
  reviews_overdue: number;
  db_size_mb: number;
}

export interface PrepublishIssue {
  level: "error" | "warning";
  code: string;
  item_id: string | null;
  message: string;
}

const DAY = 86_400_000;
const ageDays = (iso: string | null, now: number) =>
  iso ? (now - new Date(iso).getTime()) / DAY : Infinity;

export function securitySignals(s: SecurityOverview) {
  return {
    rls: (s.tables_without_rls.length ? "bad" : "ok") as Signal,
    anonWrites: (s.anon_writable_tables.length ? "bad" : "ok") as Signal,
    definer: (s.anon_executable_definer_functions ? "warn" : "ok") as Signal,
    admins: (s.admins_active < 2 ? "warn" : "ok") as Signal,
    mfa: (s.admins_without_mfa > 0 ? "warn" : "ok") as Signal,
    leaks: (s.public_adr_leaks > 0 ? "bad" : "ok") as Signal,
    changes: (s.unreviewed_sensitive_changes > 0 ? "warn" : "ok") as Signal,
  };
}

export function opsSignals(h: OpsHealth, now = Date.now()) {
  const total = h.ai_ok_24h + h.ai_failed_24h;
  const failRate = total ? h.ai_failed_24h / total : 0;
  return {
    ai: (failRate > 0.5 ? "bad" : failRate > 0.1 ? "warn" : "ok") as Signal,
    outbox: (h.outbox_failing > 0 ? "bad" : h.outbox_pending > 50 ? "warn" : "ok") as Signal,
    // Monthly review should run every month; allow a few days of slack.
    monthly: (ageDays(h.last_monthly_review, now) > 35 ? "warn" : "ok") as Signal,
    backup: (ageDays(h.last_snapshot, now) > 7 ? "warn" : "ok") as Signal,
    // Raw visitor events are pruned after 30 days; older ones mean pruning stopped.
    pruning: (ageDays(h.oldest_raw_event, now) > 32 && h.raw_events > 0 ? "bad" : "ok") as Signal,
    publicSync: (h.public_items === 0 && h.items > 0 ? "bad" : "ok") as Signal,
    reviews: (h.reviews_overdue > 0 ? "warn" : "ok") as Signal,
  };
}

/** Publishing is blocked only by error-level checks; warnings are shown but do not block. */
export function canPublish(issues: PrepublishIssue[]): boolean {
  return !issues.some((i) => i.level === "error");
}

/** Plain-language cause for an AI usage error code (English, Arabic). */
export function explainAiError(code: string): [string, string] {
  if (code.startsWith("endpoint_refused:dns_failed"))
    return [
      "Provider address lookup failed on the server",
      "Provider address lookup failed on the server",
    ];
  if (code.startsWith("endpoint_refused"))
    return [
      "Provider address was refused by the safety check",
      "Provider address was refused by the safety check",
    ];
  if (code.startsWith("empty"))
    return code.includes("finish=length")
      ? ["Answer ran out of length before any text", "Answer ran out of length before any text"]
      : ["Provider returned no text", "Provider returned no text"];
  if (code === "truncated")
    return ["Reply was cut off by the length limit", "Reply was cut off by the length limit"];
  if (code === "no_json")
    return ["Reply was plain text, not a draft", "Reply was plain text, not a draft"];
  if (code === "invalid_json")
    return ["Draft was incomplete or badly formatted", "Draft was incomplete or badly formatted"];
  if (code === "unparseable")
    return ["Reply was not in the expected format", "Reply was not in the expected format"];
  if (code === "timeout") return ["Provider took too long", "Provider took too long"];
  if (code === "network") return ["Could not reach the provider", "Could not reach the provider"];
  if (code.startsWith("http_404"))
    return [
      "Model or address not found at the provider",
      "Model or address not found at the provider",
    ];
  if (code.startsWith("http_401"))
    return ["Provider rejected the API key", "Provider rejected the API key"];
  if (code.startsWith("http_429")) return ["Provider rate limit", "Provider rate limit"];
  if (code.startsWith("http_400"))
    return ["Provider rejected the request format", "Provider rejected the request format"];
  if (code.startsWith("http_5")) return ["Provider server error", "Provider server error"];
  return ["Other error", "Other error"];
}

/** One-line summary of a decision's reason: whitespace collapsed, cut at 140 characters. */
export function shortReason(text: string | null | undefined, max = 140): string {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}
