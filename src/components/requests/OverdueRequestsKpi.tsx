import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { AlarmClock, ArrowRight } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { requestsQueryOptions } from "@/lib/requests-query";
import { overdueSummary } from "@/lib/request-sla";
import { useRequestSla } from "./use-request-sla";

/** Admin attention line: open requests past their response-time target (in-app only, no email). */
export function OverdueRequestsKpi() {
  const { tx } = useI18n();
  const sla = useRequestSla();
  const q = useQuery({ ...requestsQueryOptions(true), enabled: !!sla });
  if (!sla || !q.data) return null;
  const { overdue, thisWeek } = overdueSummary(q.data, sla);
  return (
    <section
      aria-labelledby="ov-overdue-requests"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4"
      data-testid="overdue-requests-kpi"
    >
      <div className="flex items-center gap-3">
        <AlarmClock
          className={`size-5 ${overdue ? "text-destructive" : "text-muted-foreground"}`}
          aria-hidden="true"
        />
        <div>
          <h3 id="ov-overdue-requests" className="text-sm font-semibold">
            {tx("Overdue requests")}
          </h3>
          <p className="text-sm text-muted-foreground">
            {overdue
              ? tx("{n} open requests are past their response-time target ({w} new this week).", {
                  n: overdue,
                  w: thisWeek,
                })
              : tx("No requests are past their response-time target.")}
          </p>
        </div>
      </div>
      <Link
        to="/requests"
        search={{ item: "", tab: "review" }}
        className="inline-flex items-center gap-1 text-xs font-medium text-primary"
      >
        {tx("Open review queue")} <ArrowRight className="size-3.5" />
      </Link>
    </section>
  );
}
