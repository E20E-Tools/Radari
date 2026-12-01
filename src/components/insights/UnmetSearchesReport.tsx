import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Download, RefreshCw, SearchX } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { useRadarStore } from "@/lib/radar-store";
import { dismissUnmetSearch, getUnmetSearches, restoreUnmetSearch } from "@/lib/insights.functions";
import {
  possibleMatches,
  UNMET_PERIODS,
  unmetSearchesCsv,
  type UnmetSearchReport,
} from "@/lib/unmet-searches";
import { downloadText } from "@/lib/analyze";
import { SettingsCard } from "../manage/settings-ui";
import { useConfirmDialog } from "../use-confirm-dialog";
import { Button } from "../ui/button";

/** Admin report of searches that matched no technology. Never shows who searched. */
export function UnmetSearchesReport() {
  const { tx, fmtDate } = useI18n();
  const { canEdit } = useAuth();
  const { items } = useRadarStore();
  const read = useServerFn(getUnmetSearches);
  const dismiss = useServerFn(dismissUnmetSearch);
  const restore = useServerFn(restoreUnmetSearch);
  const { confirm, confirmationDialog } = useConfirmDialog();
  const [days, setDays] = useState<(typeof UNMET_PERIODS)[number]>(30);
  const [showAll, setShowAll] = useState(false);
  const [showDismissed, setShowDismissed] = useState(false);
  const [report, setReport] = useState<UnmetSearchReport | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true);
    setError(false);
    try {
      setReport(await read({ data: { days, showAll, includeDismissed: showDismissed } }));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, [days, showAll, showDismissed]); // eslint-disable-line react-hooks/exhaustive-deps

  const matches = useMemo(() => {
    const m = new Map<string, ReturnType<typeof possibleMatches>>();
    for (const r of report?.rows ?? []) m.set(r.query, possibleMatches(r.query, items));
    return m;
  }, [report, items]);
  const matchText = (q: string) => (matches.get(q) ?? []).map((x) => x.name ?? "").join(", ");

  async function onDismiss(query: string) {
    if (
      !(await confirm(
        tx("Hide “{q}” from this report? You can show dismissed searches later.", { q: query }),
        {
          title: tx("Dismiss search"),
          confirmLabel: tx("Dismiss"),
          reversible: true,
        },
      ))
    )
      return;
    try {
      await dismiss({ data: { query } });
      toast.success(tx("Search dismissed"));
      await load();
    } catch {
      toast.error(tx("Could not dismiss this search"));
    }
  }
  async function onRestore(query: string) {
    try {
      await restore({ data: { query } });
      toast.success(tx("Search restored to the report"));
      await load();
    } catch {
      toast.error(tx("Could not restore this search"));
    }
  }
  function exportCsv() {
    if (!report) return;
    downloadText(
      unmetSearchesCsv(report.rows, matchText, [
        tx("Search text"),
        tx("Searches"),
        tx("Visitors"),
        tx("Last searched"),
        tx("Possible match"),
      ]),
      `unmet-searches-${days}d.csv`,
    );
  }

  return (
    <SettingsCard
      icon={SearchX}
      title={tx("Searches with no results")}
      description={tx(
        "What visitors looked for but could not find on the radar. Who searched is never shown.",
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
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div role="group" aria-label={tx("Period")} className="flex gap-1">
          {UNMET_PERIODS.map((d) => (
            <Button
              key={d}
              type="button"
              size="sm"
              variant={days === d ? "default" : "outline"}
              aria-pressed={days === d}
              onClick={() => setDays(d)}
            >
              {tx("{n} days", { n: d })}
            </Button>
          ))}
        </div>
        <label className="flex min-h-9 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={showAll}
            onChange={(e) => setShowAll(e.target.checked)}
          />
          {tx("Include searches by a single visitor")}
        </label>
        <label className="flex min-h-9 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={showDismissed}
            onChange={(e) => setShowDismissed(e.target.checked)}
          />
          {tx("Show dismissed")}
        </label>
      </div>
      <p className="text-xs text-muted-foreground">
        {tx(
          "Text is stored lower-case with Arabic letter forms unified; emails and long numbers are never stored. Visitors are counted per day with an anonymous key that changes daily.",
        )}
      </p>
      <div role="status" aria-live="polite" className="text-sm text-muted-foreground">
        {busy && !report
          ? tx("Loading…")
          : error
            ? tx("Could not load this report.")
            : report
              ? tx("{n} searches shown · {s} hidden (fewer than 2 visitors) · {d} dismissed", {
                  n: report.rows.length,
                  s: showAll ? 0 : report.suppressed,
                  d: report.dismissed,
                })
              : null}
      </div>
      {report && report.rows.length === 0 && !error ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          {tx("No unmatched searches in this period.")}
        </p>
      ) : null}
      {report && report.rows.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="table-stack w-full text-sm sm:min-w-[44rem]">
            <caption className="sr-only">{tx("Searches with no results")}</caption>
            <thead className="bg-muted/50 text-start text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2 text-start font-medium">
                  {tx("Search text")}
                </th>
                <th scope="col" className="px-3 py-2 text-end font-medium">
                  {tx("Searches")}
                </th>
                <th scope="col" className="px-3 py-2 text-end font-medium">
                  {tx("Visitors")}
                </th>
                <th scope="col" className="px-3 py-2 text-start font-medium">
                  {tx("Last searched")}
                </th>
                <th scope="col" className="px-3 py-2 text-start font-medium">
                  {tx("Possible match")}
                </th>
                <th scope="col" className="px-3 py-2 text-end font-medium">
                  {tx("Actions")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {report.rows.map((r) => {
                const m = matches.get(r.query) ?? [];
                return (
                  <tr key={r.query} className={r.dismissed ? "opacity-70" : undefined}>
                    <th
                      scope="row"
                      className="max-w-[16rem] break-words px-3 py-2 text-start font-medium"
                      dir="auto"
                    >
                      {r.query}
                      {r.dismissed && (
                        <span className="ms-2 rounded border border-border px-1.5 text-xs font-normal text-muted-foreground">
                          {tx("Dismissed")}
                        </span>
                      )}
                    </th>
                    <td className="px-3 py-2 text-end tabular-nums">{r.searches}</td>
                    <td className="px-3 py-2 text-end tabular-nums">{r.visitors}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <bdi>{fmtDate(r.lastSearched, { dateStyle: "medium" })}</bdi>
                    </td>
                    <td className="px-3 py-2">
                      {m.length ? (
                        <span className="flex flex-wrap gap-x-2">
                          {m.map((x) => (
                            <Link
                              key={x.id}
                              to="/tech/$itemId"
                              params={{ itemId: x.id }}
                              className="text-primary underline"
                            >
                              {x.name ?? ""}
                            </Link>
                          ))}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap justify-end gap-2">
                        {canEdit && !r.dismissed && (
                          <Button asChild size="sm" variant="outline">
                            <Link
                              to="/manage"
                              search={{ section: "technologies", tab: "list", add: r.query }}
                            >
                              {tx("Add technology")}
                            </Link>
                          </Button>
                        )}
                        {r.dismissed ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => void onRestore(r.query)}
                          >
                            {tx("Restore")}
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => void onDismiss(r.query)}
                          >
                            {tx("Dismiss")}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      {confirmationDialog}
    </SettingsCard>
  );
}
