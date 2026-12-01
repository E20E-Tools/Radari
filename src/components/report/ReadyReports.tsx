import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  CalendarClock,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  Gavel,
  History,
  LayoutGrid,
  Printer,
  ShieldAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { getPublicDecisions } from "@/lib/gov.functions";
import { requestsQueryOptions } from "@/lib/requests-query";
import { useAuth } from "@/lib/auth";
import { useFeature } from "@/lib/feature-provider";
import { useRadarStore } from "@/lib/radar-store";
import {
  changesReport,
  decisionsReport,
  gapsReport,
  requestsReport,
  reviewReport,
  summaryReport,
  type ReadyReport,
  type ReadyReportId,
} from "@/lib/ready-reports";
import { useI18n } from "@/lib/i18n";
import { formatDate } from "@/lib/format-date";

const ICON: Record<ReadyReportId, typeof LayoutGrid> = {
  summary: LayoutGrid,
  reviews: CalendarClock,
  gaps: ShieldAlert,
  changes: History,
  requests: ClipboardList,
  decisions: Gavel,
};

/** One-click reports: pick one, preview it, export it. */
export function ReadyReports() {
  const { tx, tl } = useI18n();
  const { isAdmin } = useAuth();
  const { items, categories } = useRadarStore();
  const requestsOn = useFeature("requests").allowed;
  const committeeOn = useFeature("governance_committee").allowed;
  const reqQ = useQuery({ ...requestsQueryOptions(true), enabled: isAdmin && requestsOn });
  const fetchDecisions = useServerFn(getPublicDecisions);
  const decQ = useQuery({
    queryKey: ["ready-reports-decisions"],
    queryFn: () => fetchDecisions({ data: { technologyId: null } }),
    enabled: committeeOn,
    retry: false,
  });
  const [days, setDays] = useState(90);
  const reports = useMemo(() => {
    const list: ReadyReport[] = [
      summaryReport(items, categories),
      reviewReport(items),
      gapsReport(items),
      changesReport(items, days),
    ];
    if (isAdmin && requestsOn && reqQ.data) list.push(requestsReport(reqQ.data));
    if (committeeOn && decQ.data) list.push(decisionsReport(decQ.data));
    return list;
  }, [items, categories, days, isAdmin, requestsOn, reqQ.data, committeeOn, decQ.data]);
  const [openId, setOpenId] = useState<ReadyReportId | null>(null);
  const open = reports.find((r) => r.id === openId);

  if (open)
    return (
      <ReportView report={open} onBack={() => setOpenId(null)} days={days} setDays={setDays} />
    );
  return (
    <section aria-labelledby="ready-reports" className="space-y-3">
      <h2 id="ready-reports" className="sr-only">
        {tx("Ready reports")}
      </h2>
      <p className="text-sm text-muted-foreground">
        {tx("Pick a report to preview it, then export it to Excel or CSV, or print it.")}
      </p>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {reports.map((r) => {
          const I = ICON[r.id];
          return (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => setOpenId(r.id)}
                className="flex h-full w-full flex-col items-start gap-2 rounded-xl border border-border bg-card p-4 text-start shadow-sm transition-colors hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary"
              >
                <span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary">
                  <I className="size-4" aria-hidden />
                </span>
                <span className="font-semibold text-card-foreground">{tl(r.title)}</span>
                <span className="text-sm text-muted-foreground">{tl(r.description)}</span>
                <span className="mt-auto pt-1 text-xs font-medium text-primary">{r.headline}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ReportView({
  report,
  onBack,
  days,
  setDays,
}: {
  report: ReadyReport;
  onBack: () => void;
  days: number;
  setDays: (n: number) => void;
}) {
  const { tx, tl } = useI18n();
  const file = `radar-${report.id}-${new Date().toISOString().slice(0, 10)}`;
  const t = report.table;
  return (
    <section aria-labelledby="ready-report-title" className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="size-4" /> {tx("All reports")}
        </Button>
        <span className="ms-auto flex flex-wrap gap-2">
          {report.id === "changes" && (
            <select
              aria-label={tx("Period")}
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
            >
              <option value={30}>{tx("Last 30 days")}</option>
              <option value={90}>{tx("Last 90 days")}</option>
              <option value={365}>{tx("Last 12 months")}</option>
            </select>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() => void import("@/lib/report-export").then((m) => m.exportExcel([t], file))}
          >
            <FileSpreadsheet className="size-4" /> Excel
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              void import("@/lib/report-export").then((m) =>
                m.exportTextReport([t], "csv", report.title, file),
              )
            }
          >
            <FileText className="size-4" /> CSV
          </Button>
          <Button size="sm" variant="outline" onClick={() => window.print()}>
            <Printer className="size-4" /> {tx("Print / PDF")}
          </Button>
        </span>
      </div>
      <header>
        <h2 id="ready-report-title" className="font-display text-xl font-semibold">
          {tl(report.title)}
        </h2>
        <p className="text-sm text-muted-foreground">
          {report.headline} · {tx("Generated {date}", { date: formatDate(new Date()) })}
        </p>
      </header>
      {t.rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          {tx("Nothing to report for this view.")}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="table-stack w-full text-sm">
            <thead className="bg-muted/50 text-start">
              <tr>
                {t.headers.map((h) => (
                  <th key={h} scope="col" className="px-3 py-2 text-start font-semibold">
                    {tl(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {t.rows.map((row, i) => (
                <tr key={i} className="align-top">
                  {row.map((c, j) => (
                    <td
                      key={j}
                      className={`px-3 py-2 ${typeof c === "number" ? "tabular-nums" : ""} ${j === 0 ? "font-medium" : ""}`}
                    >
                      {String(c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
