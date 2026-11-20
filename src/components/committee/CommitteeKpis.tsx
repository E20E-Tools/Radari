import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useI18n } from "@/lib/i18n";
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
import { OUTCOME_LABELS } from "@/lib/committee";
import { KPI_WINDOWS, committeeKpis, type KpiWindow } from "@/lib/committee-kpis";
import { committeeKpisQuery, errText } from "./query";
import { SampleBadge, StatusBadge } from "./ui";

const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)}%`);

/** Committee KPIs: lead time to decision, attendance, repeat deferrals, apply rate and time, follow-ups, decisions per quarter. */
export function CommitteeKpis() {
  const { tx, tl } = useI18n();
  const q = useQuery(committeeKpisQuery());
  const [win, setWin] = useState<KpiWindow>("12m");
  const k = useMemo(() => (q.data ? committeeKpis(q.data, win) : null), [q.data, win]);
  const days = (n: number | null) =>
    n === null ? "—" : tx("{n} days", { n: n.toLocaleString("en") });
  const peak = k ? Math.max(1, ...k.perPeriod.map((b) => b.total)) : 1;
  return (
    <section
      aria-labelledby="committee-kpis-title"
      className="rounded-xl border border-border bg-card/50 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            id="committee-kpis-title"
            className="font-display text-lg font-semibold text-foreground"
          >
            {tx("Committee performance")}
          </h2>
          <p className="text-xs text-muted-foreground">
            {tx(
              "Calculated from recorded meetings, decisions and follow-ups. Sample members are labelled.",
            )}
          </p>
        </div>
        <div role="group" aria-label={tx("Performance period")} className="flex flex-wrap gap-1.5">
          {KPI_WINDOWS.map((w) => (
            <Button
              key={w.id}
              type="button"
              size="sm"
              variant={win === w.id ? "default" : "outline"}
              aria-pressed={win === w.id}
              onClick={() => setWin(w.id)}
            >
              {tl(w.label)}
            </Button>
          ))}
        </div>
      </div>
      {q.isError ? (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {tx("Couldn't load the committee performance figures: {error}", {
            error: tl(errText(q.error)),
          })}
        </p>
      ) : !k ? (
        <p className="mt-4 text-sm text-muted-foreground" aria-live="polite">
          {tx("Loading…")}
        </p>
      ) : (
        <>
          <div role="list" className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
            <Kpi
              label={tx("Average time to decision")}
              value={days(k.avgDaysToDecision)}
              hint={tx("From agenda add to decision · {n} decisions", { n: k.decisions })}
            />
            <Kpi
              label={tx("Attendance rate")}
              value={pct(k.attendanceRate)}
              hint={tx("Present at sessions held")}
            />
            <Kpi
              label={tx("Deferred twice or more")}
              value={k.repeatDeferrals.length}
              hint={tx("Technologies deferred at least twice")}
            />
            <Kpi
              label={tx("Approved changes applied")}
              value={pct(k.appliedRate)}
              hint={tx("{applied} of {approved} · median {d} to apply", {
                applied: k.appliedChanges,
                approved: k.approvedChanges,
                d: days(k.medianDaysToApply),
              })}
            />
            <Kpi
              label={tx("Open follow-ups")}
              value={k.openActions}
              hint={tx("{n} overdue", { n: k.overdueActions })}
            />
            <Kpi
              label={tx("Decisions in the period")}
              value={k.decisions}
              hint={tl(KPI_WINDOWS.find((w) => w.id === win)?.label ?? "")}
            />
          </div>

          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <div className="overflow-x-auto">
              <Table>
                <caption className="mb-2 caption-top text-start text-sm font-medium text-foreground">
                  {tx("Attendance by member")}
                </caption>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tx("Member")}</TableHead>
                    <TableHead className="text-end">{tx("Present")}</TableHead>
                    <TableHead className="text-end">{tx("Rate")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {k.attendance.length ? (
                    k.attendance.map((a) => (
                      <TableRow key={a.memberId}>
                        <TableCell>
                          <span className="flex flex-wrap items-center gap-1.5">
                            {a.fullName}
                            {a.isSample && <SampleBadge />}
                            {!a.active && (
                              <StatusBadge tone="neutral">{tx("Inactive")}</StatusBadge>
                            )}
                          </span>
                        </TableCell>
                        <TableCell className="text-end tabular-nums">
                          {a.present}/{a.listed}
                        </TableCell>
                        <TableCell className="text-end tabular-nums">{pct(a.rate)}</TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={3} className="text-muted-foreground">
                        {tx("No sessions held in this period.")}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
            <div className="overflow-x-auto">
              <Table>
                <caption className="mb-2 caption-top text-start text-sm font-medium text-foreground">
                  {tx("Decisions per quarter")}
                </caption>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tx("Quarter")}</TableHead>
                    <TableHead className="text-end">{tl(OUTCOME_LABELS.approved)}</TableHead>
                    <TableHead className="text-end">{tl(OUTCOME_LABELS.rejected)}</TableHead>
                    <TableHead className="text-end">{tl(OUTCOME_LABELS.deferred)}</TableHead>
                    <TableHead className="text-end">{tx("Total")}</TableHead>
                    <TableHead className="w-28" aria-hidden="true" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {k.perPeriod.length ? (
                    k.perPeriod
                      .slice()
                      .reverse()
                      .map((b) => (
                        <TableRow key={b.key}>
                          <TableCell className="whitespace-nowrap tabular-nums">{b.key}</TableCell>
                          <TableCell className="text-end tabular-nums">{b.approved}</TableCell>
                          <TableCell className="text-end tabular-nums">{b.rejected}</TableCell>
                          <TableCell className="text-end tabular-nums">{b.deferred}</TableCell>
                          <TableCell className="text-end tabular-nums">{b.total}</TableCell>
                          <TableCell aria-hidden="true">
                            <div className="flex h-3 items-end gap-0.5">
                              {(
                                [
                                  [b.approved, "bg-primary"],
                                  [b.rejected, "bg-destructive"],
                                  [b.deferred + b.changesRequested, "bg-muted-foreground/60"],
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
                      ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={6} className="text-muted-foreground">
                        {tx("No decisions in this period.")}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
          {k.repeatDeferrals.length > 0 && (
            <div className="mt-5">
              <h3 className="text-sm font-medium text-foreground">
                {tx("Deferred twice or more")}
              </h3>
              <ul className="mt-2 space-y-1 text-sm">
                {k.repeatDeferrals.map((r) => (
                  <li key={r.key} className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{tl(r.title)}</span>
                    <StatusBadge tone="warning">
                      {tx("Deferred {n} times", { n: r.deferrals })}
                    </StatusBadge>
                    {r.latest && r.latest !== "deferred" && (
                      <span className="text-xs text-muted-foreground">
                        {tx("Latest: {v}", { v: tl(OUTCOME_LABELS[r.latest]) })}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
