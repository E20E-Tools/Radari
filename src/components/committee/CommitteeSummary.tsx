import { useI18n } from "@/lib/i18n";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Kpi } from "@/components/analyze/AnalyzePage";
import { DECISION_LABELS, type Decision } from "@/lib/committee";
import { getCommitteeSummary } from "@/lib/committee-reports.functions";
import {
  SUMMARY_PERIODS,
  summarizeCommittee,
  type SummaryInput,
  type SummaryPeriod,
} from "@/lib/committee-summary";
import { errText } from "./query";

/** Read-only overview: open requests now, plus approvals and committee decisions in the chosen period. */
export function CommitteeSummary() {
  const { tl, tx } = useI18n();
  const load = useServerFn(getCommitteeSummary);
  const [rows, setRows] = useState<SummaryInput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState<SummaryPeriod>("this_quarter");

  useEffect(() => {
    let live = true;
    load()
      .then((d) => live && setRows(d))
      .catch((e) => live && setError(errText(e)));
    return () => {
      live = false;
    };
  }, [load]);

  const summary = useMemo(() => (rows ? summarizeCommittee(rows, period) : null), [rows, period]);
  const periodLabel = tl(SUMMARY_PERIODS.find((p) => p.id === period)?.label ?? "");
  // English keeps the library label; Arabic formats the bucket date (ar-SA, Gregorian, Latin digits).
  const bucketLabel = (b: { key: string; label: string }) => b.label;
  const peak = summary
    ? Math.max(
        1,
        ...summary.trend.map((b) =>
          Math.max(b.submitted, b.approved, b.rejected, b.committeeDecisions),
        ),
      )
    : 1;

  return (
    <section
      aria-labelledby="committee-summary-title"
      className="mt-6 rounded-xl border border-border bg-card/50 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            id="committee-summary-title"
            className="font-display text-lg font-semibold text-foreground"
          >
            {tx("Summary")}
          </h2>
          <p className="text-xs text-muted-foreground">
            {tx(
              "Open requests are counted as of today; everything else covers the selected period.",
            )}
          </p>
        </div>
        <div role="group" aria-label={tx("Summary period")} className="flex flex-wrap gap-1.5">
          {SUMMARY_PERIODS.map((p) => (
            <Button
              key={p.id}
              type="button"
              size="sm"
              variant={period === p.id ? "default" : "outline"}
              aria-pressed={period === p.id}
              onClick={() => setPeriod(p.id)}
            >
              {tl(p.label)}
            </Button>
          ))}
        </div>
      </div>

      {error ? (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {tx("Couldn't load the summary: {error}", { error })}
        </p>
      ) : !summary ? (
        <p className="mt-4 text-sm text-muted-foreground" aria-live="polite">
          {tx("Loading summary…")}
        </p>
      ) : (
        <>
          <div role="list" className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi
              label={tx("Open requests")}
              value={summary.open.total}
              hint={tx("{pending} pending · {needsInfo} need info{v}", {
                pending: summary.open.pending,
                needsInfo: summary.open.needsInfo,
                v:
                  summary.open.oldestDays !== null
                    ? tx(" · oldest {n} d", { n: summary.open.oldestDays })
                    : "",
              })}
            />
            <Kpi label={tx("New requests")} value={summary.submitted} hint={periodLabel} />
            <Kpi
              label={tx("Approvals")}
              value={summary.approvals.approved}
              hint={tx("{rejected} rejected · {needsInfo} info asked{v}", {
                rejected: summary.approvals.rejected,
                needsInfo: summary.approvals.needsInfo,
                v: summary.approvals.securityApproved
                  ? ` · ${summary.approvals.securityApproved} ${tx("Cybersecurity")}`
                  : "",
              })}
            />
            <Kpi
              label={tx("Committee decisions")}
              value={summary.committee.total}
              hint={tx("{applied} applied to radar · {undecided} awaiting decision", {
                applied: summary.committee.applied,
                undecided: summary.committee.undecided,
              })}
            />
          </div>

          {summary.committee.total > 0 && (
            <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{tx("Decisions by type:")}</span>
              {(Object.keys(DECISION_LABELS) as Decision[])
                .filter((d) => summary.committee.byDecision[d])
                .map((d) => (
                  <span key={d}>
                    {tl(DECISION_LABELS[d])} {summary.committee.byDecision[d]}
                  </span>
                ))}
            </p>
          )}

          <div className="mt-4 overflow-x-auto">
            <Table>
              <caption className="sr-only">
                {tx("Requests and decisions per {granularity}, {periodLabel}", {
                  granularity: summary.granularity === "week" ? tx("week") : tx("month"),
                  periodLabel,
                })}
              </caption>
              <TableHeader>
                <TableRow>
                  <TableHead>
                    {summary.granularity === "week" ? tx("Week of") : tx("Month")}
                  </TableHead>
                  <TableHead className="text-end">{tx("New requests")}</TableHead>
                  <TableHead className="text-end">{tx("Approved")}</TableHead>
                  <TableHead className="text-end">{tx("Rejected")}</TableHead>
                  <TableHead className="text-end">{tx("Committee decisions")}</TableHead>
                  <TableHead className="w-40" aria-hidden="true" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {summary.trend
                  .slice()
                  .reverse()
                  .map((b) => (
                    <TableRow key={b.key}>
                      <TableCell className="whitespace-nowrap">{bucketLabel(b)}</TableCell>
                      <TableCell className="text-end tabular-nums">{b.submitted}</TableCell>
                      <TableCell className="text-end tabular-nums">{b.approved}</TableCell>
                      <TableCell className="text-end tabular-nums">{b.rejected}</TableCell>
                      <TableCell className="text-end tabular-nums">
                        {b.committeeDecisions}
                      </TableCell>
                      <TableCell aria-hidden="true">
                        <div className="flex h-3 items-end gap-0.5">
                          {(
                            [
                              [b.submitted, "bg-muted-foreground/60"],
                              [b.approved, "bg-primary"],
                              [b.rejected, "bg-destructive"],
                              [b.committeeDecisions, "bg-accent-foreground/70"],
                            ] as const
                          ).map(([n, tone], i) => (
                            <span
                              key={i}
                              className={`h-full rounded-sm ${tone}`}
                              style={{ width: `${(n / peak) * 2.25}rem`, minWidth: n ? 3 : 0 }}
                            />
                          ))}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{tx("Counts include only requests your account is allowed to see.")}</span>
            {summary.open.total > 0 && (
              <Button asChild size="sm" variant="outline">
                <Link to="/requests" search={{ item: "", tab: "review" }}>
                  {tx("Review open requests")}
                </Link>
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
