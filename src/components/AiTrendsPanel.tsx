import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { RefreshCw, Sparkles } from "lucide-react";
import { Button } from "./ui/button";
import { useAuth } from "@/lib/auth";
import { useFeature } from "@/lib/feature-provider";
import { getAiTrends, getTrendsLastRun, refreshAiTrendsNow } from "@/lib/ai-trends.functions";
import { AI_PRICES_CHECKED } from "@/lib/ai-prices";
import { AI_KNOWLEDGE_NOTE, formatRunTime } from "@/lib/ai-insights";
import { WEEK_MS, trendChanges } from "@/lib/ai-trends";
import { useI18n } from "@/lib/i18n";

export function AiTrendsPanel() {
  const { isAdmin } = useAuth();
  const { t, tx, tl } = useI18n();
  const read = useServerFn(getAiTrends);
  const refresh = useServerFn(refreshAiTrendsNow);
  const query = useQuery({ queryKey: ["ai-trends"], queryFn: () => read(), retry: false });
  const readLast = useServerFn(getTrendsLastRun);
  const last = useQuery({
    queryKey: ["ai-trends-last-run"],
    queryFn: () => readLast(),
    enabled: isAdmin,
    retry: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const state = query.data?.state;
  const run = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await refresh({ data: { requestId: `trends-${crypto.randomUUID()}` } });
      if (!result.ok) setError(tl(result.error));
      await Promise.all([query.refetch(), last.refetch()]);
    } catch {
      setError(tx("Unable to confirm the refresh. Check its status before trying again."));
    } finally {
      setBusy(false);
    }
  };
  const changesOn = useFeature("trends_changes").allowed;
  const changes =
    changesOn && state?.report && state.previous
      ? trendChanges(state.report, state.previous.rings)
      : null;
  const ringName = (ring: string) => t(`ring.${ring}` as never);
  const stale = state?.updatedAt ? Date.now() - Date.parse(state.updatedAt) >= WEEK_MS : false;
  return (
    <section className="space-y-3 border-y border-border py-5" aria-labelledby="ai-trends-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="ai-trends-heading" className="flex items-center gap-2 font-semibold">
          <Sparkles className="size-4 text-primary" aria-hidden />
          {tx("AI technology trends")}
        </h2>
        {isAdmin && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void run()}
            disabled={busy || !query.data?.installed || state?.running}
          >
            <RefreshCw className={`size-4 ${busy ? "animate-spin" : ""}`} aria-hidden />
            {busy ? tx("Refreshing…") : tx("Refresh now")}
          </Button>
        )}
      </div>
      {query.isPending && <p role="status">{tx("Loading AI trends…")}</p>}
      {query.isError && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">
          {tx("Unable to load AI trends.")}
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
            {tx("Retry")}
          </Button>
        </div>
      )}
      {query.data?.installed === false && (
        <p className="text-sm text-muted-foreground">
          {tx("AI trends is awaiting database activation. Weekly refresh is not active.")}
        </p>
      )}
      {state && (
        <>
          <p className="text-sm text-muted-foreground" role="status">
            {tx("Last updated:")}{" "}
            {state.updatedAt ? formatRunTime(state.updatedAt) : tx("Not yet updated")} ·{" "}
            {state.weeklyEnabled
              ? tx("Weekly refresh enabled")
              : tx("Weekly refresh not activated")}
            {stale ? ` · ${tx("Update due")}` : ""}
          </p>
          {isAdmin && last.data && (
            <p className="text-xs text-muted-foreground">
              {tx("Last run {when} ({kind}, {status}): {in} input and {out} output tokens", {
                when: formatRunTime(last.data.at),
                kind: last.data.scheduled ? tx("scheduled") : tx("manual"),
                status: last.data.status,
                in: last.data.tokensIn.toLocaleString("en-US"),
                out: last.data.tokensOut.toLocaleString("en-US"),
              })}
              {last.data.cost != null
                ? `, ${tx("about {cost} at list price ({date})", {
                    cost: `$${last.data.cost.toFixed(last.data.cost < 0.01 ? 4 : 2)}`,
                    date: AI_PRICES_CHECKED,
                  })}`
                : ""}
              {last.data.estimated ? ` ${tx("(token counts estimated)")}` : ""}.
            </p>
          )}
          {state.running && (
            <p className="text-sm" role="status">
              {tx("A refresh is in progress or awaiting review.")}
            </p>
          )}
          {state.paused && (
            <p className="text-sm text-destructive" role="alert">
              {tx("Refresh paused ({reason}). The last successful report is retained.", {
                reason: state.paused,
              })}
            </p>
          )}
          {!state.report && (
            <p className="text-sm text-muted-foreground">{tx("No AI trends report yet.")}</p>
          )}
          {state.report && (
            <div className="space-y-4">
              <p className="text-sm">{state.report.summary}</p>
              {changes && (
                <div className="rounded-lg border border-border bg-muted/40 p-4 text-sm">
                  <h3 className="mb-2 font-semibold">
                    {state.previous?.period
                      ? tx("What changed since the report of {date}", {
                          date: state.previous.period,
                        })
                      : tx("What changed since the previous report")}
                  </h3>
                  {changes.ringChanged.length + changes.added.length + changes.removed.length ===
                  0 ? (
                    <p className="text-muted-foreground">
                      {tx("No suggested ring changed, and the same technologies were covered.")}
                    </p>
                  ) : (
                    <ul className="ms-4 list-disc space-y-1">
                      {changes.intoHold.length > 0 && (
                        <li className="font-medium">
                          {tx("Now suggested for Hold (stop new use): {names}", {
                            names: changes.intoHold.join(", "),
                          })}
                        </li>
                      )}
                      {changes.outOfHold.length > 0 && (
                        <li className="font-medium">
                          {tx("No longer suggested for Hold: {names}", {
                            names: changes.outOfHold.join(", "),
                          })}
                        </li>
                      )}
                      {changes.ringChanged.map((c) => (
                        <li key={c.ref}>
                          {tx("{name}: suggested ring moved from {from} to {to}", {
                            name: c.ref,
                            from: ringName(c.from),
                            to: ringName(c.to),
                          })}
                        </li>
                      ))}
                      {changes.added.length > 0 && (
                        <li>{tx("Newly covered: {names}", { names: changes.added.join(", ") })}</li>
                      )}
                      {changes.removed.length > 0 && (
                        <li>
                          {tx("No longer covered: {names}", { names: changes.removed.join(", ") })}
                        </li>
                      )}
                    </ul>
                  )}
                </div>
              )}
              <div className="grid gap-4 lg:grid-cols-2">
                {state.report.technologies.map((item) => (
                  <article
                    key={item.ref}
                    className="min-w-0 rounded-lg border border-border bg-card p-4 text-sm break-words"
                  >
                    <h3 className="mb-3 font-semibold">
                      {item.ref} · {tx("Suggested ring")}:{" "}
                      {item.suggestedRing ? t(`ring.${item.suggestedRing}` as never) : ""}
                    </h3>
                    <dl className="space-y-2">
                      {[
                        ["Benefit", item.benefit],
                        ["Current state", item.currentState],
                        ["Future outlook", item.future],
                        ["Radar suitability", item.radarSuitability],
                        ["Ring rationale", item.ringReason],
                      ].map(([label, value]) => (
                        <div key={label}>
                          <dt className="text-xs font-semibold text-muted-foreground">
                            {tl(label ?? "")}
                          </dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                    <h4 className="mt-3 text-xs font-semibold text-muted-foreground">
                      {tx("Applications & improvements")}
                    </h4>
                    <ul className="ms-4 list-disc">
                      {item.applications.map((value, index) => (
                        <li key={index}>{value}</li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>
            </div>
          )}
        </>
      )}
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <p className="text-xs text-muted-foreground">{AI_KNOWLEDGE_NOTE["en"]}</p>
    </section>
  );
}
