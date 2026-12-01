import { useI18n } from "@/lib/i18n";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getHoldReport } from "@/lib/teams.functions";
import {
  filterHoldReport,
  holdReportSummary,
  type HoldReportFilter,
  type HoldReportRow,
} from "@/lib/hold-report";
import { USAGE_LABEL } from "@/lib/teams";
import { safeCsvCell } from "@/lib/item-field-rules";

const KIND_LABEL: Record<HoldReportRow["kind"], string> = {
  hold_usage: "Team uses a Hold technology",
  assess_no_review: "Assess without review date",
};

// Neutralise spreadsheet formulas and quote every cell (shared encoder).
const csvCell = (v: string | null) => safeCsvCell(v);

/** R22 Hold compliance report in Settings → Reports. */
export function HoldReportSection() {
  const { tl, tx } = useI18n();
  const load = useServerFn(getHoldReport);
  const [rows, setRows] = useState<HoldReportRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<HoldReportFilter>({});

  useEffect(() => {
    load()
      .then(setRows)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Unable to load report"));
  }, [load]);

  const shown = useMemo(() => filterHoldReport(rows ?? [], filter), [rows, filter]);
  const summary = useMemo(() => holdReportSummary(shown), [shown]);
  const teams = useMemo(
    () => [...new Set((rows ?? []).map((r) => r.team_name).filter(Boolean) as string[])].sort(),
    [rows],
  );

  const toggleKind = (k: HoldReportRow["kind"]) => {
    const cur = filter.kinds ?? [];
    setFilter({ ...filter, kinds: cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k] });
  };

  const exportCsv = () => {
    const head = ["Type", "Technology", "Ring", "Quadrant", "Team", "Status", "Since"];
    const body = shown.map((r) =>
      [
        KIND_LABEL[r.kind],
        r.item_name ?? r.item_id,
        r.ring,
        r.quadrant,
        r.team_name,
        r.status,
        r.since,
      ]
        .map(csvCell)
        .join(","),
    );
    const url = URL.createObjectURL(
      new Blob([[head.map(csvCell).join(","), ...body].join("\n")], {
        type: "text/csv;charset=utf-8",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "hold-compliance.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section
      className="mt-6 rounded-xl border border-border bg-card p-5"
      aria-labelledby="hold-heading"
    >
      <h2 id="hold-heading" className="font-display text-base font-semibold text-foreground">
        {tx("Hold compliance")}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {tx("Teams still using Hold technologies, and Assess items with no review date.")}
      </p>
      {error ? (
        <p className="mt-4 text-sm text-destructive">{error}</p>
      ) : rows === null ? (
        <p className="mt-4 text-sm text-muted-foreground">{tx("Loading…")}</p>
      ) : (
        <>
          <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              ["Hold technologies in use", summary.holdItems],
              ["Teams on Hold", summary.teamsOnHold],
              ["Assess without review", summary.assessWithoutReview],
            ].map(([label, n]) => (
              <div key={label} className="rounded-lg border border-border p-3">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="font-display text-2xl font-semibold text-foreground">{n}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-4 flex flex-wrap items-end gap-2">
            {(Object.keys(KIND_LABEL) as HoldReportRow["kind"][]).map((k) => (
              <Button
                key={k}
                type="button"
                size="sm"
                variant={filter.kinds?.includes(k) ? "default" : "outline"}
                aria-pressed={!!filter.kinds?.includes(k)}
                onClick={() => toggleKind(k)}
              >
                {tl(KIND_LABEL[k])}
              </Button>
            ))}
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              {tx("Team")}
              <select
                className="rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
                value={filter.teams?.[0] ?? ""}
                onChange={(e) =>
                  setFilter({ ...filter, teams: e.target.value ? [e.target.value] : [] })
                }
              >
                <option value="">{tx("All teams")}</option>
                {teams.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              {tx("Search")}
              <Input
                className="w-48"
                value={filter.query ?? ""}
                onChange={(e) => setFilter({ ...filter, query: e.target.value })}
              />
            </label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={exportCsv}
              disabled={!shown.length}
            >
              {tx("Export CSV")}
            </Button>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="table-stack w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-3">{tx("Type")}</th>
                  <th className="py-2 pr-3">{tx("Technology")}</th>
                  <th className="py-2 pr-3">{tx("Team")}</th>
                  <th className="py-2 pr-3">{tx("Status")}</th>
                  <th className="py-2">{tx("Since")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-3 text-muted-foreground">
                      {tx("Nothing to report.")}
                    </td>
                  </tr>
                )}
                {shown.map((r, i) => (
                  <tr key={`${r.kind}-${r.item_id}-${r.team_name ?? ""}-${i}`}>
                    <td className="py-2 pr-3 text-muted-foreground">{tl(KIND_LABEL[r.kind])}</td>
                    <td className="py-2 pr-3 text-foreground">{r.item_name ?? r.item_id}</td>
                    <td className="py-2 pr-3">{r.team_name ?? "—"}</td>
                    <td className="py-2 pr-3">{r.status ? tl(USAGE_LABEL[r.status]) : "—"}</td>
                    <td className="py-2">{r.since ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
