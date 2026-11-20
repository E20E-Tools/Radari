import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { CalendarClock, Download, MessageSquareHeart, RefreshCw } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { getFeedbackReport, getFeedbackSummaryPreview } from "@/lib/insights.functions";
import {
  FEEDBACK_PERIODS,
  FEEDBACK_REASONS,
  topReasons,
  type FeedbackReport as Report,
} from "@/lib/tech-feedback";
import { safeCsvCell } from "@/lib/item-field-rules";
import { downloadText } from "@/lib/analyze";
import { SettingRow, SettingsCard } from "../manage/settings-ui";
import { Button } from "../ui/button";

/** Admin view of "Was this page helpful?" votes. Comments are admin-only; voters are never shown. */
export function FeedbackReport() {
  const { tx, fmtDate } = useI18n();
  const read = useServerFn(getFeedbackReport);
  const [days, setDays] = useState<(typeof FEEDBACK_PERIODS)[number]>(30);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true);
    setError(false);
    try {
      setReport(await read({ data: { days } }));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, [days]); // eslint-disable-line react-hooks/exhaustive-deps

  function exportCsv() {
    if (!report) return;
    const head = [
      tx("Technology"),
      tx("Votes"),
      tx("Helpful"),
      tx("Not helpful"),
      tx("Helpful %"),
      ...FEEDBACK_REASONS.map((r) => tx(r.label)),
      tx("Latest comments"),
    ];
    const lines = [head.map(safeCsvCell).join(",")];
    for (const r of report.rows)
      lines.push(
        [
          r.name ?? "",
          r.votes,
          r.helpful,
          r.notHelpful,
          r.helpfulPct,
          ...FEEDBACK_REASONS.map((x) => r.reasons[x.id] ?? 0),
          r.comments.map((c) => c.text).join(" | "),
        ]
          .map(safeCsvCell)
          .join(","),
      );
    downloadText(lines.join("\r\n"), `technology-feedback-${days}d.csv`);
  }

  const t = report?.totals;
  return (
    <div className="space-y-6">
      <SettingsCard
        icon={MessageSquareHeart}
        title={tx("Technology page feedback")}
        description={tx(
          "Answers to “Was this page helpful?”, least helpful first. Comments are visible to admins only; who voted is never shown.",
        )}
        layout="stack"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void load()}
              disabled={busy}
            >
              <RefreshCw className="size-4" aria-hidden="true" /> {tx("Refresh")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={exportCsv}
              disabled={!report?.rows.length}
            >
              <Download className="size-4" aria-hidden="true" /> {tx("Export CSV")}
            </Button>
          </div>
        }
      >
        <div role="group" aria-label={tx("Period")} className="flex flex-wrap gap-1">
          {FEEDBACK_PERIODS.map((d) => (
            <Button
              key={d}
              type="button"
              size="sm"
              variant={days === d ? "default" : "outline"}
              aria-pressed={days === d}
              onClick={() => setDays(d)}
            >
              {d === 365 ? tx("12 months") : tx("{n} days", { n: d })}
            </Button>
          ))}
        </div>
        <div role="status" aria-live="polite" className="text-sm text-muted-foreground">
          {busy && !report
            ? tx("Loading…")
            : error
              ? tx("Could not load this report.")
              : t
                ? tx("{v} votes · {p}% helpful · {c} comments", {
                    v: t.votes,
                    p: t.votes ? Math.round((100 * t.helpful) / t.votes) : 0,
                    c: t.comments,
                  })
                : null}
        </div>
        {report && report.rows.length === 0 && !error ? (
          <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            {tx("No feedback in this period.")}
          </p>
        ) : null}
        {report && report.rows.length > 0 ? (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {report.rows.map((r) => (
              <li key={r.itemId} className="space-y-2 p-3">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <Link
                    to="/tech/$itemId"
                    params={{ itemId: r.itemId }}
                    className="me-auto font-medium text-primary underline"
                  >
                    {r.name ?? ""}
                  </Link>
                  <span
                    className={`font-display text-lg font-semibold tabular-nums ${r.helpfulPct < 50 ? "text-destructive" : "text-foreground"}`}
                  >
                    {tx("{p}% helpful", { p: r.helpfulPct })}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {tx("{v} votes · {n} not helpful", { v: r.votes, n: r.notHelpful })}
                  </span>
                </div>
                <div
                  className="h-1.5 overflow-hidden rounded-full bg-muted"
                  role="img"
                  aria-label={tx("{p}% helpful", { p: r.helpfulPct })}
                >
                  <div className="h-full bg-primary" style={{ width: `${r.helpfulPct}%` }} />
                </div>
                {topReasons(r.reasons).length > 0 && (
                  <p className="flex flex-wrap gap-1.5 text-xs">
                    <span className="text-muted-foreground">{tx("Top reasons:")}</span>
                    {topReasons(r.reasons).map((x) => (
                      <span key={x.id} className="rounded-full border border-border px-2">
                        {tx(x.label)} · {x.count}
                      </span>
                    ))}
                  </p>
                )}
                {r.comments.length > 0 && (
                  <details className="text-sm">
                    <summary className="cursor-pointer text-xs font-medium text-primary">
                      {tx("Latest comments ({n})", { n: r.comments.length })}
                    </summary>
                    <ul className="mt-2 space-y-1">
                      {r.comments.map((c, i) => (
                        <li key={i} className="rounded-md bg-muted/50 px-2 py-1">
                          <p className="whitespace-pre-wrap break-words" dir="auto">
                            {c.text}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            <bdi>{fmtDate(c.at, { dateStyle: "medium" })}</bdi>
                          </p>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            ))}
          </ul>
        ) : null}
      </SettingsCard>
      <FeedbackSummaryStatus />
    </div>
  );
}

/** Read-only status + dry-run preview of the monthly admin summary; nothing is sent from here. */
function FeedbackSummaryStatus() {
  const { tx, fmtDate } = useI18n();
  const read = useServerFn(getFeedbackSummaryPreview);
  const [data, setData] = useState<Awaited<ReturnType<typeof getFeedbackSummaryPreview>> | null>(
    null,
  );
  const [error, setError] = useState(false);
  useEffect(() => {
    read()
      .then(setData)
      .catch(() => setError(true));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <SettingsCard
      icon={CalendarClock}
      title={tx("Monthly feedback summary")}
      description={tx(
        "On the first working day of each month (Riyadh time), admins get an in-app notice listing the five least helpful technologies of the previous month.",
      )}
    >
      {error ? (
        <p className="py-3 text-sm text-destructive">{tx("Could not load this report.")}</p>
      ) : !data ? (
        <p className="py-3 text-sm text-muted-foreground">{tx("Loading…")}</p>
      ) : (
        <>
          <SettingRow label={tx("Service switch")} hint={tx("Features → Monthly feedback summary")}>
            <span className="text-sm font-medium">{data.enabled ? tx("On") : tx("Off")}</span>
          </SettingRow>
          <SettingRow
            label={tx("Live delivery")}
            hint={tx("Held until the owner approves live notices.")}
          >
            <span className="text-sm font-medium">
              {data.deliveryReleased ? tx("Released") : tx("Held")}
            </span>
          </SettingRow>
          <SettingRow label={tx("Last run")}>
            <span className="text-sm">
              {data.lastRun
                ? tx("{date} · {n} technologies · {r} recipients", {
                    date: fmtDate(data.lastRun.at, { dateStyle: "medium" }),
                    n: data.lastRun.result.items,
                    r: data.lastRun.result.recipients,
                  })
                : tx("Never")}
            </span>
          </SettingRow>
          <div className="py-3">
            <p className="text-sm font-medium">
              {tx("Feedback this month (preview, nothing sent)")}
            </p>
            {data.items.length === 0 ? (
              <p className="mt-1 text-sm text-muted-foreground">
                {tx("No “not helpful” votes this month.")}
              </p>
            ) : (
              <ol className="mt-2 list-decimal space-y-1 ps-5 text-sm">
                {data.items.map((i) => (
                  <li key={i.id}>
                    <Link
                      to="/tech/$itemId"
                      params={{ itemId: i.id }}
                      className="text-primary underline"
                    >
                      {i.name ?? ""}
                    </Link>{" "}
                    <span className="text-muted-foreground">
                      · {tx("{p}% helpful", { p: i.helpfulPct })}
                      {i.reasons.length > 0 &&
                        ` · ${i.reasons
                          .map((r) =>
                            tx(
                              FEEDBACK_REASONS.find((x) => x.id === r.reason)?.label ?? "Outdated",
                            ),
                          )
                          .join(", ")}`}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </>
      )}
    </SettingsCard>
  );
}
