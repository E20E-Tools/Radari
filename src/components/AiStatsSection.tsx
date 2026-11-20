import { useEffect, useState } from "react";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";
import { SettingsCard } from "@/components/manage/settings-ui";

interface Log {
  id: string;
  model: string | null;
  question: string | null;
  latency_ms: number | null;
  ok: boolean;
  rating: number | null;
  created_at: string;
}

const LOG_CAP = 500;

/** Assistant answer speed and user ratings, read from the assistant log. */
export function AiStatsSection() {
  const { tx } = useI18n();
  const [logs, setLogs] = useState<Log[]>([]);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    supabase
      .from("assistant_logs")
      .select("id, model, question, latency_ms, ok, rating, created_at")
      .order("created_at", { ascending: false })
      .limit(LOG_CAP)
      .then(({ data, error }) => {
        setLoadError(!!error);
        setLogs((data ?? []) as Log[]);
      });
  }, []);

  const okLogs = logs.filter((l) => l.ok && l.latency_ms != null);
  const avg = okLogs.length
    ? okLogs.reduce((s, l) => s + (l.latency_ms ?? 0), 0) / okLogs.length / 1000
    : 0;
  const sorted = okLogs.map((l) => l.latency_ms!).sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)]! / 1000 : 0;
  const up = logs.filter((l) => l.rating === 1).length;
  const down = logs.filter((l) => l.rating === -1).length;
  const failed = logs.filter((l) => !l.ok).length;
  const pct = up + down ? Math.round((up / (up + down)) * 100) : null;

  const stat = (label: string, value: string) => (
    <div className="rounded-lg border border-border bg-background p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold text-foreground">{value}</p>
    </div>
  );

  return (
    <SettingsCard
      layout="stack"
      title={tx("Assistant speed & answer ratings")}
      description={tx("Reply time, ratings and failures for the latest assistant questions.")}
    >
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {stat("Questions", String(logs.length))}
        {stat("Average reply time", `${avg.toFixed(1)}s`)}
        {stat("Typical reply time", `${median.toFixed(1)}s`)}
        {stat("Helpful ratings", pct == null ? "—" : `${pct}% (${up}/${up + down})`)}
        {stat("Failed requests", String(failed))}
      </div>
      {loadError && (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {tx("Could not load assistant statistics. Refresh the page to try again.")}
        </p>
      )}
      {logs.length >= LOG_CAP && (
        <p className="mt-4 text-sm text-muted-foreground">
          {tx(
            "Figures cover only the latest {LOG_CAP} questions; older questions are not included.",
            { LOG_CAP },
          )}
        </p>
      )}
      {logs.length === 0 && !loadError ? (
        <p className="mt-4 text-sm text-muted-foreground">{tx("No questions yet.")}</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="p-2 text-start">{tx("Time")}</th>
                <th className="p-2 text-start">{tx("Question")}</th>
                <th className="p-2 text-start">{tx("Reply time")}</th>
                <th className="p-2 text-start">{tx("Rating")}</th>
              </tr>
            </thead>
            <tbody>
              {logs.slice(0, 30).map((l) => (
                <tr key={l.id} className="border-t border-border text-foreground">
                  <td className="whitespace-nowrap p-2 text-muted-foreground">
                    {new Date(l.created_at).toLocaleString("en")}
                  </td>
                  <td className="max-w-md truncate p-2" title={l.question ?? ""}>
                    {l.question}
                  </td>
                  <td className="p-2">
                    {l.ok ? (
                      `${((l.latency_ms ?? 0) / 1000).toFixed(1)}s`
                    ) : (
                      <span className="text-destructive">{"failed"}</span>
                    )}
                  </td>
                  <td className="p-2">
                    {l.rating === 1 ? (
                      <ThumbsUp className="size-4 text-primary" />
                    ) : l.rating === -1 ? (
                      <ThumbsDown className="size-4 text-destructive" />
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SettingsCard>
  );
}
