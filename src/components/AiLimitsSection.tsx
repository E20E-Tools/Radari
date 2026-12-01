import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  SettingRow,
  SettingsActions,
  SettingsCard,
  settingsInput,
} from "@/components/manage/settings-ui";
import { supabase } from "@/integrations/supabase/client";
import { parseDailyLimit, parseUsageSummary, type UsageSummary } from "@/lib/ai-limits";
import { useI18n } from "@/lib/i18n";
import { formatDateTime } from "@/lib/format-date";

const n = (v: number) => v.toLocaleString("en-US");

/**
 * The daily AI request limit for regular users (admins and site services are never limited)
 * and the request log with token counts. Both database functions check for an active admin.
 */
export function AiLimitsSection() {
  const { tx, tl } = useI18n();
  const [summary, setSummary] = useState<UsageSummary | null>(null);
  const [limit, setLimit] = useState("");
  const [msg, setMsg] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoadError(false);
    const { data, error } = await supabase.rpc("ai_usage_summary");
    if (error) {
      setLoadError(true);
      return;
    }
    const s = parseUsageSummary(data);
    setSummary(s);
    setLimit(String(s.dailyRequests));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onSave() {
    const parsed = parseDailyLimit(limit);
    if (!parsed.ok) {
      setMsg(parsed.error);
      return;
    }
    setSaving(true);
    setMsg("");
    const { error } = await supabase.rpc("ai_limits_set", { _daily: parsed.value });
    setSaving(false);
    if (error) {
      setMsg("The limit was not saved. Please try again.");
      return;
    }
    setMsg("Saved.");
    await load();
  }

  return (
    <SettingsCard
      title={tx("Limits for regular users")}
      description={tx(
        "Applies to signed-in users who are not admins. Admins and the site's own AI services, such as AI Suggest, have no limit.",
      )}
      actions={
        <Button type="button" variant="ghost" size="sm" onClick={() => void load()}>
          <RefreshCw className="size-4" aria-hidden="true" />
          {tx("Refresh")}
        </Button>
      }
    >
      <SettingRow
        label={tx("AI requests per user per day")}
        hint={tx("0 turns AI off for regular users. The counter resets every day.")}
        htmlFor="ai-daily-limit"
      >
        <input
          id="ai-daily-limit"
          className={`${settingsInput} sm:w-32`}
          inputMode="numeric"
          value={limit}
          onChange={(e) => setLimit(e.target.value)}
          disabled={!summary}
        />
      </SettingRow>
      <SettingsActions>
        {msg && (
          <p role="status" className="me-auto text-sm text-muted-foreground">
            {tl(msg)}
          </p>
        )}
        <Button type="button" onClick={() => void onSave()} disabled={!summary || saving}>
          {tx("Save")}
        </Button>
      </SettingsActions>

      <div className="space-y-3 pt-4">
        <h3 className="text-sm font-semibold text-foreground">{tx("AI usage")}</h3>
        {loadError && (
          <p role="alert" className="text-sm text-destructive">
            {tx("Usage could not be loaded.")}
          </p>
        )}
        {summary && (
          <>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              {(
                [
                  ["Today", summary.today],
                  ["This month", summary.month],
                ] as const
              ).map(([label, t]) => (
                <div key={label} className="rounded-md border border-border bg-background p-3">
                  <dt className="text-muted-foreground">{tl(label)}</dt>
                  <dd className="text-foreground">
                    {tx("{r} requests · {e} failed · {i} tokens in · {o} tokens out", {
                      r: n(t.requests),
                      e: n(t.errors),
                      i: n(t.tokensIn),
                      o: n(t.tokensOut),
                    })}
                  </dd>
                </div>
              ))}
            </dl>
            {summary.recent.length === 0 ? (
              <p className="text-sm text-muted-foreground">{tx("No AI requests yet.")}</p>
            ) : (
              <div className="max-h-96 overflow-auto rounded-md border border-border">
                <table className="table-stack w-full text-left text-xs">
                  <caption className="sr-only">{tx("Latest AI requests")}</caption>
                  <thead className="sticky top-0 bg-muted text-muted-foreground">
                    <tr>
                      {[
                        "Time",
                        "User",
                        "Feature",
                        "Model",
                        "Status",
                        "Tokens in",
                        "Tokens out",
                      ].map((h) => (
                        <th key={h} scope="col" className="px-3 py-2 font-medium">
                          {tl(h)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {summary.recent.map((r, i) => (
                      <tr key={`${r.at}-${i}`} className="border-t border-border">
                        <td className="whitespace-nowrap px-3 py-2">
                          {r.at ? formatDateTime(r.at) : "—"}
                        </td>
                        <td className="px-3 py-2" dir="ltr">
                          {r.who}
                        </td>
                        <td className="px-3 py-2">{tl(r.feature)}</td>
                        <td className="px-3 py-2" dir="ltr">
                          {r.model}
                        </td>
                        <td className="px-3 py-2">{r.status}</td>
                        <td className="px-3 py-2 tabular-nums">{n(r.tokensIn)}</td>
                        <td className="px-3 py-2 tabular-nums">{n(r.tokensOut)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </SettingsCard>
  );
}
