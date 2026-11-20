/** Admin view of AI usage: one daily limit for non-admins and a token-only request log. */

export interface UsageTotals {
  requests: number;
  errors: number;
  tokensIn: number;
  tokensOut: number;
}

export interface UsageEntry {
  at: string;
  who: string;
  feature: string;
  model: string;
  status: string;
  tokensIn: number;
  tokensOut: number;
}

export interface UsageSummary {
  dailyRequests: number;
  today: UsageTotals;
  month: UsageTotals;
  recent: UsageEntry[];
}

/** Largest daily limit the database accepts. */
export const MAX_DAILY_REQUESTS = 100000;

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};
const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : fallback);

function totals(raw: unknown): UsageTotals {
  const t = (raw ?? {}) as Record<string, unknown>;
  return {
    requests: num(t["requests"]),
    errors: num(t["errors"]),
    tokensIn: num(t["tokens_in"]),
    tokensOut: num(t["tokens_out"]),
  };
}

/** Plain-English name for a usage kind recorded by the gate. */
export function featureLabel(kind: string): string {
  if (kind === "classify") return "Classification";
  if (kind === "assistant") return "Assistant & AI tools";
  return kind || "AI";
}

/** Reads ai_usage_summary() defensively; unknown or missing fields become zeros. */
export function parseUsageSummary(raw: unknown): UsageSummary {
  const r = (raw ?? {}) as Record<string, unknown>;
  const recent = Array.isArray(r["recent"]) ? r["recent"] : [];
  return {
    dailyRequests: num(r["daily_requests"]),
    today: totals(r["today"]),
    month: totals(r["month"]),
    recent: recent.map((x) => {
      const e = (x ?? {}) as Record<string, unknown>;
      return {
        at: str(e["started_at"]),
        who: str(e["who"], "Unknown"),
        feature: featureLabel(str(e["kind"])),
        model: str(e["model"], "—"),
        status: str(e["status"], "unknown"),
        tokensIn: num(e["tokens_in"]),
        tokensOut: num(e["tokens_out"]),
      };
    }),
  };
}

/** Validates the daily limit typed by an admin: a whole number from 0 to MAX_DAILY_REQUESTS. */
export function parseDailyLimit(
  input: string,
): { ok: true; value: number } | { ok: false; error: string } {
  const t = input.trim();
  if (!/^\d+$/.test(t)) return { ok: false, error: "Enter a whole number of requests." };
  const value = Number(t);
  if (value > MAX_DAILY_REQUESTS)
    return {
      ok: false,
      error: `The limit can be at most ${MAX_DAILY_REQUESTS.toLocaleString("en-US")}.`,
    };
  return { ok: true, value };
}
