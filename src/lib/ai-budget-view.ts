export interface UsageSummary {
  settings: {
    user_per_minute: number;
    user_daily: number;
    user_monthly: number;
    org_daily: number;
    org_monthly: number;
    org_monthly_usd: number;
    user_concurrent: number;
    org_concurrent: number;
    max_input_chars: number;
    max_output_tokens: number;
    timeout_ms: number;
    alert_pct: number;
    breaker_failures: number;
    breaker_cooldown_s: number;
    log_prompts: boolean;
    breaker_open_until: string | null;
  };
  today: {
    requests: number;
    errors: number;
    cost_usd: number;
    avg_latency_ms: number;
    tokens: number;
  };
  month: { requests: number; errors: number; cost_usd: number; cost_known: number };
  running: number;
  blocked_today: Record<string, number>;
  errors_recent: { at: string; kind: string; status: string; code: string | null }[];
}

/** Threshold alerts shown to admins when usage crosses alert_pct of any organisation limit. */
export function budgetAlerts(s: UsageSummary): { key: string; en: string }[] {
  const pct = s.settings.alert_pct / 100;
  const out: { key: string; en: string }[] = [];
  const check = (key: string, used: number, limit: number, en: string) => {
    if (limit > 0 && used >= limit * pct)
      out.push({
        key,
        en: `${en}: ${Math.round((used / limit) * 100)}% used.`,
      });
  };
  check("daily", s.today.requests, s.settings.org_daily, "Daily organisation limit");
  check("monthly", s.month.requests, s.settings.org_monthly, "Monthly organisation limit");
  check(
    "spend",
    Number(s.month.cost_usd),
    Number(s.settings.org_monthly_usd),
    "Monthly spend limit",
  );
  if (s.today.requests >= 10 && s.today.errors / s.today.requests >= 0.25)
    out.push({
      key: "errors",
      en: `High error rate today (${s.today.errors}/${s.today.requests}).`,
    });
  return out;
}
