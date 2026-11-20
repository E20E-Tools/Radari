import { guardFeatureRoute, useFeatures } from "@/lib/feature-provider";
import { safeUrl } from "@/lib/item-guidance";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, GitCompare, Link2, Printer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useRadarStore, useCategoryLabel } from "@/lib/radar-store";
import { useI18n } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { listApprovedForCompare } from "@/lib/assessments.functions";
import { RINGS, RING_COLOR_VAR } from "@/lib/radar-types";
import { computeIndicators, indicatorKinds, indicatorLabels } from "@/lib/radar-indicators";
import {
  COMPARE_MAX,
  COMPARE_MIN,
  buildCompareRows,
  compareToCsv,
  differencesOnly,
  groupCompareRows,
  parseCompareIds,
  rowDiffers,
  type CompareAssessment,
} from "@/lib/compare";
import { AnalyzeCard, AnalyzePage, EmptyState, RingPill } from "@/components/analyze/AnalyzePage";
import { TechCombobox } from "@/components/analyze/parts";
import { downloadText } from "@/lib/analyze";

export const Route = createFileRoute("/compare")({
  staticData: { sitemap: true },
  beforeLoad: () => guardFeatureRoute("compare"),
  validateSearch: (s: Record<string, unknown>): { ids?: string } => {
    const ids = parseCompareIds(s["ids"]);
    return ids.length ? { ids: ids.join(",") } : {};
  },
  head: () => ({
    meta: [
      { title: "Compare Technologies | Tech Radar" },
      {
        name: "description",
        content:
          "Compare two to four radar technologies side by side: ring, section, tags, assessment scores and review dates.",
      },
      { property: "og:title", content: "Compare Technologies | Tech Radar" },
      {
        property: "og:description",
        content:
          "Side-by-side comparison of published radar technologies with differences-only view and CSV export.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ComparePage,
});

function ComparePage() {
  const { items } = useRadarStore();
  const sectionLabel = useCategoryLabel();
  const { t, tx, tl } = useI18n();
  const { user, hasRole } = useAuth();
  const features = useFeatures();
  const navigate = useNavigate({ from: "/compare" });
  const search = Route.useSearch();
  const known = useMemo(() => new Set(items.map((i) => i.id)), [items]);
  const ids = parseCompareIds(search.ids, items.length ? known : undefined);
  const chosen = ids
    .map((id) => items.find((i) => i.id === id))
    .filter((i): i is NonNullable<typeof i> => Boolean(i));
  const [diffOnly, setDiffOnly] = useState(false);
  const [copied, setCopied] = useState(false);
  const authorized = Boolean(user) && hasRole;
  const fetchScores = useServerFn(listApprovedForCompare);
  const scores = useQuery({
    queryKey: ["compare-assessments", ids.join(",")],
    enabled: authorized && features.allowed("assessments") && ids.length > 0,
    queryFn: () => fetchScores({ data: { itemIds: ids } }),
  });
  const assessments =
    authorized && scores.data
      ? new Map<string, CompareAssessment>(scores.data.map((a) => [a.itemId, a]))
      : null;
  const rows = buildCompareRows(chosen, {
    authorized,
    sectionLabel,
    ringLabel: (r) => t(`ring.${r}` as never),
    assessments,
  });
  const shown = diffOnly ? differencesOnly(rows) : rows;
  const na = tx("Not available");
  const setIds = (next: string[]) =>
    navigate({ search: next.length ? { ids: next.join(",") } : {}, replace: true });
  const ready = chosen.length >= COMPARE_MIN;

  const exportCsv = () =>
    downloadText(compareToCsv(chosen, shown, "Not available"), "technology-comparison.csv");

  // Suggestions: two or three technologies sharing a section, preferring different rings.
  const suggestions = useMemo(() => {
    const bySection = new Map<string, typeof items>();
    for (const i of items) bySection.set(i.quadrant, [...(bySection.get(i.quadrant) ?? []), i]);
    return [...bySection.values()]
      .map((g) => {
        const picks = RINGS.map((r) => g.find((i) => i.ring === r)).filter(
          (i): i is NonNullable<typeof i> => Boolean(i),
        );
        return picks.slice(0, 3);
      })
      .filter((p) => p.length >= COMPARE_MIN)
      .slice(0, 4);
  }, [items]);

  const options = items
    .filter((i) => !ids.includes(i.id))
    .map((i) => ({ id: i.id, name: i.name ?? "" }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <AnalyzePage
      path="/compare"
      title={tx("Compare")}
      description={tx("Put {min} to {max} technologies side by side.", {
        min: COMPARE_MIN,
        max: COMPARE_MAX,
      })}
      actions={
        <>
          <Button
            variant="outline"
            size="sm"
            disabled={!ready}
            onClick={async () => {
              await navigator.clipboard.writeText(window.location.href);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
          >
            <Link2 className="size-4" />
            {copied ? tx("Copied") : tx("Copy link")}
          </Button>
          <Button variant="outline" size="sm" disabled={!ready} onClick={exportCsv}>
            <Download className="size-4" />
            {tx("CSV")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!ready || !features.allowed("print_pdf")}
            onClick={() => window.print()}
          >
            <Printer className="size-4" />
            {tx("Print / PDF")}
          </Button>
        </>
      }
    >
      <AnalyzeCard className="print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          {chosen.map((i) => (
            <span
              key={i.id}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-muted/40 ps-3 pe-1 text-sm text-foreground"
            >
              <span
                className="size-2 rounded-full"
                style={{ background: RING_COLOR_VAR[i.ring] }}
                aria-hidden="true"
              />
              {i.name ?? ""}
              <Button
                variant="ghost"
                size="icon-sm"
                type="button"
                aria-label={tx("Remove {name}", { name: i.name ?? "" })}
                onClick={() => setIds(ids.filter((x) => x !== i.id))}
              >
                <X className="size-4" />
              </Button>
            </span>
          ))}
          {chosen.length < COMPARE_MAX ? (
            <TechCombobox
              options={options}
              value=""
              onChange={(id) => setIds([...ids, id])}
              placeholder={tx("Add technology")}
              label={tx("Add technology")}
            />
          ) : (
            <span className="text-xs text-muted-foreground">{tx("Maximum of 4 reached")}</span>
          )}
          <label className="ms-auto flex items-center gap-2 text-sm text-foreground">
            <Switch checked={diffOnly} onCheckedChange={setDiffOnly} />
            {tx("Differences only")}
          </label>
        </div>
        {!authorized && (
          <p className="mt-2 text-xs text-muted-foreground">
            {tx("Sign in to see owners, security status and assessment scores.")}
          </p>
        )}
      </AnalyzeCard>

      {!ready ? (
        <EmptyState
          icon={GitCompare}
          title={tx("Pick at least two technologies")}
          body={tx("Use Add technology above, or start from one of these comparisons.")}
          action={
            suggestions.length ? (
              <div className="flex flex-wrap justify-center gap-2">
                {suggestions.map((s) => (
                  <Button
                    key={s.map((i) => i.id).join()}
                    variant="outline"
                    size="sm"
                    onClick={() => setIds(s.map((i) => i.id))}
                  >
                    {s.map((i) => i.name ?? "").join(` ${tx("vs")} `)}
                  </Button>
                ))}
              </div>
            ) : undefined
          }
        />
      ) : (
        <>
          <AnalyzeCard title={tx("Where they sit")} className="print:break-inside-avoid">
            <div className="grid grid-cols-4 gap-1 text-center text-xs">
              {RINGS.map((r) => (
                <div
                  key={r}
                  className="min-h-16 rounded-md border p-2"
                  style={{
                    borderColor: RING_COLOR_VAR[r],
                    background: `color-mix(in oklab, ${RING_COLOR_VAR[r]} 10%, transparent)`,
                  }}
                >
                  <p className="font-medium text-foreground">{t(`ring.${r}` as never)}</p>
                  <ul className="mt-1 space-y-0.5">
                    {chosen
                      .filter((i) => i.ring === r)
                      .map((i) => (
                        <li key={i.id} className="truncate text-foreground" title={i.name ?? ""}>
                          ● {i.name ?? ""}
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </div>
          </AnalyzeCard>
          <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
            <table className="w-full min-w-[640px] border-collapse text-sm">
              <caption className="sr-only">{tx("Technology comparison")}</caption>
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="w-40 p-3 text-start align-bottom text-xs font-medium text-muted-foreground"
                  >
                    {tx("Field")}
                  </th>
                  {chosen.map((i) => {
                    const kinds = indicatorLabels(indicatorKinds(computeIndicators(i)));
                    return (
                      <th key={i.id} scope="col" className="p-3 text-start align-top font-normal">
                        <div
                          className="space-y-1.5 rounded-lg border-t-4 bg-muted/30 p-3"
                          style={{ borderTopColor: RING_COLOR_VAR[i.ring] }}
                        >
                          <Link
                            to="/tech/$itemId"
                            params={{ itemId: i.id }}
                            className="block break-words font-semibold text-foreground hover:underline"
                          >
                            {i.name ?? ""}
                          </Link>
                          <div className="flex flex-wrap items-center gap-1">
                            <RingPill ring={i.ring} />
                            <span className="text-xs text-muted-foreground">
                              {sectionLabel(i.quadrant)}
                            </span>
                          </div>
                          {kinds.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {kinds.map((k) => (
                                <span
                                  key={k}
                                  className="rounded-full bg-background px-1.5 py-0.5 text-[11px] text-foreground"
                                >
                                  {tx(k)}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              {shown.length === 0 ? (
                <tbody>
                  <tr>
                    <td
                      colSpan={chosen.length + 1}
                      className="p-6 text-center text-muted-foreground"
                    >
                      {tx("These technologies don't differ on any shown field.")}
                    </td>
                  </tr>
                </tbody>
              ) : (
                groupCompareRows(shown).map((g) => (
                  <tbody key={g.group}>
                    <tr className="bg-muted/40">
                      <th
                        scope="colgroup"
                        colSpan={chosen.length + 1}
                        className="px-3 py-1.5 text-start text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                      >
                        {tl(g.group)}
                      </th>
                    </tr>
                    {g.rows.map((r) => {
                      const differs = rowDiffers(r);
                      return (
                        <tr key={r.key} className="border-t border-border align-top">
                          <th
                            scope="row"
                            className="p-3 text-start font-medium text-muted-foreground"
                          >
                            {tl(r.label[0])}
                            {differs && (
                              <span className="ms-1 text-primary" aria-label={tx("differs")}>
                                •
                              </span>
                            )}
                          </th>
                          {r.values.map((v, idx) => (
                            <td
                              key={idx}
                              className={`p-3 ${diffOnly && differs ? "bg-primary/5" : ""}`}
                            >
                              {v == null ? (
                                <span className="italic text-muted-foreground">{na}</span>
                              ) : r.links?.[idx] ? (
                                <ul className="space-y-1">
                                  {r.links[idx]!.filter((u) => safeUrl(u)).map((u) => (
                                    <li key={u}>
                                      <a
                                        href={u}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="break-all text-primary underline-offset-2 hover:underline"
                                      >
                                        {u}
                                      </a>
                                    </li>
                                  ))}
                                </ul>
                              ) : (
                                <span className="whitespace-pre-wrap break-words text-foreground">
                                  {v}
                                </span>
                              )}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                ))
              )}
            </table>
          </div>
          <p className="text-xs text-muted-foreground print:hidden">
            {tx(
              "The link only contains technology IDs; each viewer sees only what their access allows.",
            )}
          </p>
        </>
      )}
    </AnalyzePage>
  );
}
