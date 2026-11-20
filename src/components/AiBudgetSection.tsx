import { Button } from "@/components/ui/button";
import { AiUsagePolicy } from "@/components/AiUsagePolicy";
import { useEffect, useState } from "react";
import { useDraftGuard } from "@/components/manage/unsaved-context";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { typedRpc } from "@/lib/typed-rpc";
import { useI18n } from "@/lib/i18n";
import { budgetAlerts, type UsageSummary } from "@/lib/ai-budget-view";
import { FIXED_AI_MODELS } from "@/lib/ai-models";
import {
  AdvancedSettings,
  SettingRow,
  SettingsActions,
  SettingsCard,
  SettingsSubheading,
  settingsInput,
} from "@/components/manage/settings-ui";
import { Switch } from "@/components/ui/switch";

const FIELDS: [keyof UsageSummary["settings"], string, string][] = [
  ["user_per_minute", "Per user / minute", "user_per_minute"],
  ["user_daily", "Per user / day", "user_daily"],
  ["user_monthly", "Per user / month", "user_monthly"],
  ["org_daily", "Organisation / day", "org_daily"],
  ["org_monthly", "Organisation / month", "org_monthly"],
  ["org_monthly_usd", "Monthly spend limit (USD, 0 = off)", "org_monthly_usd"],
  ["user_concurrent", "Parallel per user", "user_concurrent"],
  ["org_concurrent", "Parallel organisation", "org_concurrent"],
  ["max_input_chars", "Max conversation characters", "max_input_chars"],
  ["max_output_tokens", "Max answer tokens", "max_output_tokens"],
  ["timeout_ms", "Timeout (ms)", "timeout_ms"],
  ["alert_pct", "Alert at % of limit", "alert_pct"],
  ["breaker_failures", "Pause after N failures", "breaker_failures"],
  ["breaker_cooldown_s", "Pause length (s)", "breaker_cooldown_s"],
];

export function AiBudgetSection() {
  const { tx, tl } = useI18n();
  const [s, setS] = useState<UsageSummary | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [logPrompts, setLogPrompts] = useState(false);
  const [unpriced, setUnpriced] = useState<{ model: string; configured: boolean }[]>([]);

  const load = async () => {
    const { data, error } = await typedRpc(supabase, "ai_usage_summary");
    if (error) {
      toast.error(error.message);
      return;
    }
    const u = data as unknown as UsageSummary;
    setS(u);
    setDraft(Object.fromEntries(FIELDS.map(([k]) => [k, String(u.settings[k])])));
    setLogPrompts(u.settings.log_prompts);
    const up = await typedRpc(supabase, "ai_unpriced_models", { _models: [...FIXED_AI_MODELS] });
    setUnpriced(
      up.error ? [] : ((up.data ?? []) as unknown as { model: string; configured: boolean }[]),
    );
  };
  useEffect(() => {
    void load();
  }, []);

  const save = async (extra: object = {}) => {
    const body = {
      ...Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, Number(v)])),
      log_prompts: logPrompts,
      ...extra,
    };
    const { error } = await typedRpc(supabase, "ai_save_budget", { _s: body as Json });
    if (error) toast.error(tx("Not saved: {message}", { message: error.message }));
    else {
      toast.success(tx("Saved"));
      await load();
    }
  };

  const budgetDirty =
    !!s &&
    (logPrompts !== s.settings.log_prompts ||
      FIELDS.some(([k]) => (draft[k] ?? "") !== String(s.settings[k])));
  useDraftGuard("ai-budget", budgetDirty, () => {
    if (!s) return;
    setDraft(Object.fromEntries(FIELDS.map(([k]) => [k, String(s.settings[k])])));
    setLogPrompts(s.settings.log_prompts);
  });

  if (!s) return null;
  const alerts = budgetAlerts(s);
  const breakerOpen =
    s.settings.breaker_open_until && Date.parse(s.settings.breaker_open_until) > Date.now();
  const stat = (label: string, value: string) => (
    <div className="rounded-lg border border-border bg-background p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold text-foreground">{value}</p>
    </div>
  );

  return (
    <SettingsCard layout="stack" title={tx("AI limits & usage")}>
      <AiUsagePolicy />
      <p className="mt-2 text-sm text-muted-foreground">
        {tx(
          "Personal per-minute, daily and monthly request quotas apply to viewers only. Admins and editors are exempt; site-wide budgets, concurrency and safety controls still apply.",
        )}
      </p>
      {alerts.map((a) => (
        <p
          key={a.key}
          className="mt-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-foreground"
        >
          {a.en}
        </p>
      ))}
      {unpriced.length > 0 && (
        <div
          role="alert"
          className="mt-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-foreground"
        >
          <p className="font-medium">
            {Number(s.settings.org_monthly_usd) > 0
              ? tx(
                  "These AI models have no price, so their requests are refused while the monthly spend limit is on:",
                )
              : tx(
                  "These AI models have no price, so their spend is not counted. If you turn on a monthly spend limit, their requests will be refused:",
                )}
          </p>
          <ul className="mt-1 list-disc ps-5" dir="ltr">
            {unpriced.map((m) => (
              <li key={m.model}>
                <code>{m.model}</code>
                {m.configured
                  ? tx(" (selected provider model)")
                  : tx(" (used by a built-in feature)")}
              </li>
            ))}
          </ul>
        </div>
      )}
      {breakerOpen && (
        <p className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-foreground">
          {tx("AI is paused after repeated provider failures.")}
          <Button
            variant="outline"
            size="sm"
            onClick={() => void save({ reset_breaker: true })}
            type="button"
          >
            {tx("Resume now")}
          </Button>
        </p>
      )}
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stat("Requests today", `${s.today.requests} / ${s.settings.org_daily}`)}
        {stat("Requests this month", `${s.month.requests} / ${s.settings.org_monthly}`)}
        {stat(
          "Spend this month",
          `$${Number(s.month.cost_usd).toFixed(4)}${s.month.cost_known < s.month.requests ? " (partial)" : ""}`,
        )}
        {stat("Avg latency today", `${(s.today.avg_latency_ms / 1000).toFixed(1)}s`)}
        {stat("Errors today", String(s.today.errors))}
        {stat("Running now", String(s.running))}
        {stat("Org remaining today", String(Math.max(0, s.settings.org_daily - s.today.requests)))}
        {stat("Blocked today", String(Object.values(s.blocked_today).reduce((a, b) => a + b, 0)))}
      </div>
      {Object.keys(s.blocked_today).length > 0 && (
        <p className="mt-2 text-xs text-muted-foreground" dir="ltr">
          {Object.entries(s.blocked_today)
            .map(([k, v]) => `${k}: ${v}`)
            .join(" · ")}
        </p>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        {tx(
          "Known spending includes provider-reported USD and estimates calculated using admission prices. Unpriced usage is unknown; AI Cost Analytics separates these amounts.",
        )}
      </p>

      <SettingsSubheading>{tx("Limits")}</SettingsSubheading>
      <div className="divide-y divide-border">
        {FIELDS.map(([k, en, arL]) => (
          <SettingRow key={k} label={tl(en)} htmlFor={`ai-limit-${k}`}>
            <input
              id={`ai-limit-${k}`}
              type="number"
              min={0}
              value={draft[k] ?? ""}
              onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))}
              className={`${settingsInput} w-32`}
            />
          </SettingRow>
        ))}
      </div>
      <div className="pt-3">
        <AdvancedSettings label={tx("Privacy")}>
          <SettingRow
            label={tx("Store users' question text in logs")}
            hint={tx("Off by default for privacy.")}
            htmlFor="ai-log-prompts"
          >
            <Switch id="ai-log-prompts" checked={logPrompts} onCheckedChange={setLogPrompts} />
          </SettingRow>
        </AdvancedSettings>
      </div>
      <SettingsActions>
        <Button onClick={() => void save()} type="button">
          {tx("Save limits")}
        </Button>
      </SettingsActions>

      {s.errors_recent.length > 0 && (
        <>
          <div className="pt-3">
            <AdvancedSettings
              label={tx("Recent errors ({length})", { length: s.errors_recent.length })}
            >
              <ul className="divide-y divide-border rounded-md border border-border text-xs">
                {s.errors_recent.map((e, i) => (
                  <li key={i} className="flex gap-3 px-3 py-1.5">
                    <span className="text-muted-foreground">
                      {new Date(e.at).toLocaleString("en")}
                    </span>
                    <span>{e.kind}</span>
                    <span>{e.status}</span>
                    <span dir="ltr">{e.code}</span>
                  </li>
                ))}
              </ul>
            </AdvancedSettings>
          </div>
        </>
      )}
    </SettingsCard>
  );
}
