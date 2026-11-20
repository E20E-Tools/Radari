import { useI18n } from "@/lib/i18n";
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, FileSpreadsheet, FileText, RotateCcw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/analyze/AnalyzePage";
import { useRadarStore } from "@/lib/radar-store";
import { OUTCOME_LABELS, radarEffectText, type Outcome } from "@/lib/committee";
import {
  EMPTY_DECISION_FILTER,
  applyState,
  decisionTechKey,
  filterDecisions,
  type ApplyState,
  type DecisionRow,
} from "@/lib/committee-flow";
import { exportExcel, exportTextReport } from "@/lib/report-export";
import type { ReportTable } from "@/lib/report-data";
import { PrintPdfButton } from "@/components/PrintPdfButton";
import {
  committeeDecisionsQuery,
  committeeHomeQuery,
  committeeMeetingQuery,
  errText,
} from "./query";
import { downloadMinutesPdf } from "./minutes";
import { ApplyBadge, OutcomeBadge, StatusBadge } from "./ui";
import { VOTE_RESULT_LABELS } from "@/lib/committee-rules";
import { field, fmtDate } from "./format";

const recusalLine = (r: DecisionRow) =>
  r.recusals
    .map((x) => `${x.name} (${x.kind === "requester" ? "requester" : x.reason})`)
    .join("; ");

/** Register rows for spreadsheet/CSV export (the shared exporter neutralises formulas). */
function registerTable(rows: DecisionRow[]): ReportTable {
  return {
    name: "Decisions",
    headers: [
      "Decided",
      "Technology",
      "Meeting",
      "Outcome",
      "Radar change",
      "Radar status",
      "Applied",
      "Reason",
      "Vote",
      "Vote result",
      "Override reason",
      "Recused",
    ],
    rows: rows.map((r) => [
      (r.decidedAt ?? "").slice(0, 10),
      r.title,
      r.meetingTitle,
      r.outcome ? OUTCOME_LABELS[r.outcome] : "",
      radarEffectText(r),
      { applied: "Applied", pending: "Waiting to apply", none: "No radar change" }[applyState(r)],
      (r.appliedAt ?? "").slice(0, 10),
      r.rationale,
      r.voteNote,
      r.voteResult ? VOTE_RESULT_LABELS[r.voteResult] : "",
      r.overrideReason ?? "",
      recusalLine(r),
    ]),
  };
}

/** Searchable decision register with radar-apply status, recusals and exports (Excel, CSV, print/PDF). */
export function DecisionsPage() {
  const { tl, tx } = useI18n();
  const { data: rows } = useSuspenseQuery(committeeDecisionsQuery());
  const { data: home } = useSuspenseQuery(committeeHomeQuery());
  const qc = useQueryClient();
  const { settings } = useRadarStore();
  const [f, setF] = useState(EMPTY_DECISION_FILTER);
  const shown = useMemo(() => filterDecisions(rows, f), [rows, f]);
  const site = settings.title || "Technology Radar";
  const dirty = JSON.stringify(f) !== JSON.stringify(EMPTY_DECISION_FILTER);
  const meeting = home.meetings.find((m) => m.id === f.meetingId);
  const technologies = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of rows) if (!seen.has(decisionTechKey(r))) seen.set(decisionTechKey(r), r.title);
    return [...seen].sort((a, b) => a[1].localeCompare(b[1]));
  }, [rows]);

  if (!rows.length)
    return (
      <EmptyState
        title={tx("No decisions yet")}
        body={tx("Decisions appear here once they are recorded during a meeting session.")}
        action={
          <Button asChild variant="outline">
            <Link to="/manage/committee/meetings">{tx("Go to meetings")}</Link>
          </Button>
        }
      />
    );

  return (
    <div className="space-y-4">
      <h2 className="hidden text-lg font-semibold print:block">
        {tx("Decision register")} — {site}
      </h2>
      <div className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-7 print:hidden">
        <label className="relative text-sm lg:col-span-2">
          {tx("Search")}
          <Search
            aria-hidden="true"
            className="absolute start-2.5 top-[2.1rem] size-4 text-muted-foreground"
          />
          <Input
            className="mt-1 ps-8"
            placeholder={tx("Technology or reason")}
            value={f.text}
            onChange={(e) => setF({ ...f, text: e.target.value })}
          />
        </label>
        <label className="text-sm">
          {tx("Meeting")}
          <select
            className={field}
            value={f.meetingId}
            onChange={(e) => setF({ ...f, meetingId: e.target.value })}
          >
            <option value="">{tx("All meetings")}</option>
            {home.meetings.map((m) => (
              <option key={m.id} value={m.id}>
                {tl(m.title)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          {tx("Technology")}
          <select
            className={field}
            value={f.technology}
            onChange={(e) => setF({ ...f, technology: e.target.value })}
          >
            <option value="">{tx("All technologies")}</option>
            {technologies.map(([key, title]) => (
              <option key={key} value={key}>
                {tl(title)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          {tx("Outcome")}
          <select
            className={field}
            value={f.outcome}
            onChange={(e) => setF({ ...f, outcome: e.target.value as Outcome | "" })}
          >
            <option value="">{tx("All outcomes")}</option>
            {(Object.keys(OUTCOME_LABELS) as Outcome[]).map((o) => (
              <option key={o} value={o}>
                {tl(OUTCOME_LABELS[o])}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          {tx("Radar")}
          <select
            className={field}
            value={f.apply}
            onChange={(e) => setF({ ...f, apply: e.target.value as ApplyState | "" })}
          >
            <option value="">{tx("Any")}</option>
            <option value="pending">{tx("Waiting to apply")}</option>
            <option value="applied">{tx("Applied")}</option>
            <option value="none">{tx("No radar change")}</option>
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-sm">
            {tx("From")}
            <Input
              className="mt-1"
              type="date"
              value={f.from}
              onChange={(e) => setF({ ...f, from: e.target.value })}
            />
          </label>
          <label className="text-sm">
            {tx("To")}
            <Input
              className="mt-1"
              type="date"
              value={f.to}
              onChange={(e) => setF({ ...f, to: e.target.value })}
            />
          </label>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {tx("{length} of {length2} decisions", { length: shown.length, length2: rows.length })}
        </p>
        {dirty && (
          <Button variant="ghost" size="sm" onClick={() => setF(EMPTY_DECISION_FILTER)}>
            <RotateCcw aria-hidden="true" /> {tx("Clear filters")}
          </Button>
        )}
        <div className="ms-auto flex flex-wrap gap-2 print:hidden">
          {meeting && (
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                try {
                  const d = await qc.fetchQuery(committeeMeetingQuery(meeting.id));
                  await downloadMinutesPdf(d, site, settings.logo);
                } catch (e) {
                  toast.error(errText(e));
                }
              }}
            >
              <Download aria-hidden="true" /> {tx("Minutes of this meeting (PDF)")}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={!shown.length}
            onClick={() => void exportExcel([registerTable(shown)], "Committee-decisions")}
          >
            <FileSpreadsheet aria-hidden="true" /> {tx("Export Excel")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!shown.length}
            onClick={() =>
              exportTextReport(
                [registerTable(shown)],
                "csv",
                "Committee decisions",
                "Committee-decisions",
              )
            }
          >
            <FileText aria-hidden="true" /> {tx("Export CSV")}
          </Button>
          <PrintPdfButton title={tx("Decision register")} disabled={!shown.length} />
        </div>
      </div>
      {shown.length ? (
        <div className="overflow-x-auto rounded-xl border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tx("Decided")}</TableHead>
                <TableHead>{tx("Technology")}</TableHead>
                <TableHead>{tx("Meeting")}</TableHead>
                <TableHead>{tx("Outcome")}</TableHead>
                <TableHead>{tx("Radar change")}</TableHead>
                <TableHead>{tx("Radar status")}</TableHead>
                <TableHead className="min-w-64">{tx("Reason")}</TableHead>
                <TableHead>{tx("Vote")}</TableHead>
                <TableHead className="min-w-40">{tx("Recused")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap">
                    {fmtDate(r.decidedAt ?? r.meetsAt)}
                  </TableCell>
                  <TableCell>
                    <Link
                      to="/manage/committee/items/$itemId"
                      params={{ itemId: r.id }}
                      className="font-medium text-foreground underline-offset-4 hover:underline"
                    >
                      {tl(r.title)}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <Link
                      to="/manage/committee/meetings/$meetingId"
                      params={{ meetingId: r.meetingId }}
                      className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                    >
                      {r.meetingTitle}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <OutcomeBadge outcome={r.outcome} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{tl(radarEffectText(r))}</TableCell>
                  <TableCell>
                    <ApplyBadge state={applyState(r)} />
                    {r.appliedAt && (
                      <span className="mt-1 block whitespace-nowrap text-xs text-muted-foreground">
                        {fmtDate(r.appliedAt)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {r.rationale}
                    {r.overrideReason && (
                      <span className="mt-1 block text-foreground">
                        <StatusBadge tone="warning">
                          {tx("Override of the vote result")}
                        </StatusBadge>{" "}
                        {r.overrideReason}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {r.voteNote || "—"}
                    {r.voteResult && (
                      <span className="block">{tl(VOTE_RESULT_LABELS[r.voteResult])}</span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {r.recusals.length
                      ? r.recusals.map((x, i) => (
                          <span key={i} className="block">
                            {x.name} ({x.kind === "requester" ? tx("requester") : x.reason})
                          </span>
                        ))
                      : "—"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <EmptyState
          title={tx("No decisions match")}
          body={tx("Try other filters or clear them.")}
        />
      )}
    </div>
  );
}
