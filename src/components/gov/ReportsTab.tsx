import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getGovMetrics, type GovBoard } from "@/lib/gov.functions";
import {
  CHANNEL_LABEL,
  OUTCOME_LABEL,
  metricValue,
  quarterRange,
  recentQuarters,
  type Channel,
} from "@/lib/gov";
import { Card, Empty, Field, Stat } from "./ui";
import { fieldClass } from "./ui-helpers";

const YEAR = "last-12-months";

/** Period summary of the committee's work, printable for leadership. */
export function ReportsTab({ board }: { board: GovBoard }) {
  const periods = recentQuarters(8);
  const [period, setPeriod] = useState(periods[0] ?? YEAR);
  const range =
    period === YEAR
      ? {
          from: new Date(Date.now() - 365 * 86_400_000).toISOString(),
          to: new Date(Date.now() + 86_400_000).toISOString(),
        }
      : quarterRange(period);
  const load = useServerFn(getGovMetrics);
  const q = useQuery({ queryKey: ["gov-metrics", period], queryFn: () => load({ data: range }) });
  const m = q.data;
  const pct = (v: number | null) => (v == null ? "—" : `${v}%`);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2 print:hidden">
        <Field label="Period">
          <select className={fieldClass} value={period} onChange={(e) => setPeriod(e.target.value)}>
            <option value={YEAR}>Last 12 months</option>
            {periods.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </Field>
        <Button variant="outline" onClick={() => window.print()}>
          <Printer className="size-4" aria-hidden="true" /> Print report
        </Button>
      </div>
      <h2 className="hidden text-xl font-semibold print:block">
        Governance committee report — {period === YEAR ? "last 12 months" : period}
      </h2>
      {!m ? (
        <p className="text-sm text-muted-foreground">
          {q.isError ? "The report could not be loaded." : "Loading the report…"}
        </p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label="Final decisions"
              value={m.decisions}
              hint={`${m.meetings} meetings held`}
            />
            <Stat label="Average days to decide" value={m.avg_lead_days ?? "—"} />
            <Stat label="Decided on time" value={pct(metricValue(m, "decisions_on_time"))} />
            <Stat
              label="Actions completed"
              value={pct(metricValue(m, "execution_rate"))}
              hint={`${m.actions_done} of ${m.actions_total}`}
            />
            <Stat label="Actions on time" value={pct(metricValue(m, "actions_on_time"))} />
            <Stat
              label="Achieved their aim"
              value={pct(metricValue(m, "impact_achieved"))}
              hint={`${m.impact_reviewed} impact reviews`}
            />
            <Stat
              label="Waiting now"
              value={m.waiting}
              hint={`${m.past_due} past the deadline`}
              tone={m.past_due ? "warn" : "neutral"}
            />
            <Stat
              label="Active exceptions"
              value={m.exceptions_active}
              hint={`${m.exceptions_expiring} expiring within 30 days`}
            />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Outcomes">
              <Bars
                rows={Object.entries(m.outcomes).map(([k, v]) => ({
                  label: OUTCOME_LABEL[k] ?? k,
                  value: v,
                }))}
                caption="Decisions by outcome"
              />
            </Card>
            <Card title="How decisions were made">
              <Bars
                rows={Object.entries(m.channels).map(([k, v]) => ({
                  label: CHANNEL_LABEL[k as Channel] ?? k,
                  value: v,
                }))}
                caption="Final decisions by channel"
              />
            </Card>
          </div>
          <Card title="Decisions by month">
            <Bars
              rows={m.by_month.map((r) => ({ label: r.month, value: r.decisions }))}
              caption="Final decisions per month"
            />
          </Card>
          <Card title="Participation">
            {m.members.length ? (
              <table className="table-stack w-full text-sm">
                <caption className="sr-only">Member participation in the period</caption>
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-1 pr-3 font-medium">Member</th>
                    <th className="py-1 pr-3 font-medium">Attended</th>
                    <th className="py-1 pr-3 font-medium">Votes cast</th>
                    <th className="py-1 font-medium">Overdue actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {m.members
                    .filter((x) => x.active)
                    .map((x) => (
                      <tr key={x.id}>
                        <td className="py-1 pr-3">{x.name}</td>
                        <td className="py-1 pr-3 tabular-nums">
                          {x.meetings ? `${x.present} of ${x.meetings}` : "—"}
                        </td>
                        <td className="py-1 pr-3 tabular-nums">{x.votes}</td>
                        <td className="py-1 tabular-nums">{x.overdue_actions}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            ) : (
              <Empty title="No members yet" />
            )}
          </Card>
          <p className="text-xs text-muted-foreground">
            {board.decisions.length} decisions on record in total. Counts come from the committee
            record; votes and names are never shown in the public decision log.
          </p>
        </>
      )}
    </div>
  );
}

/** Horizontal bars with the numbers in text and a screen-reader table. */
function Bars({ rows, caption }: { rows: { label: string; value: number }[]; caption: string }) {
  if (!rows.length)
    return <p className="text-sm text-muted-foreground">No data for this period.</p>;
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <>
      <table className="sr-only">
        <caption>{caption}</caption>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row">{r.label}</th>
              <td>{r.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul aria-hidden="true" className="space-y-2">
        {rows.map((r) => (
          <li key={r.label} className="grid grid-cols-[8rem_1fr_2rem] items-center gap-2 text-sm">
            <span className="truncate">{r.label}</span>
            <span className="h-3 rounded bg-muted">
              <span
                className="block h-3 rounded bg-primary"
                style={{ width: `${(r.value / max) * 100}%` }}
              />
            </span>
            <span className="text-right tabular-nums">{r.value}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
