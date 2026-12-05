import { movesPerMonth, movesYearOverYear } from "@/lib/move-trend";
import { guardFeatureRoute } from "@/lib/feature-provider";
import { createFileRoute, Link } from "@tanstack/react-router";
import { lazy, Suspense, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

// Recharts is heavy; load the chart components only when this page renders.
const MonthlyRingChart = lazy(() =>
  import("@/components/trends-charts").then((m) => ({ default: m.MonthlyRingChart })),
);
const RingHistoryChart = lazy(() =>
  import("@/components/trends-charts").then((m) => ({ default: m.RingHistoryChart })),
);
const chartFallback = (
  <div className="h-full w-full animate-pulse rounded-md bg-muted/40 motion-reduce:animate-none" />
);
import { Download } from "lucide-react";
import { useCategoryLabel } from "@/lib/radar-store";
import { downloadText, pct, ringCounts, ringNames } from "@/lib/analyze";
import {
  AnalyzeCard,
  AnalyzePage,
  AnalyzeSkeleton,
  EmptyState,
  ErrorState,
  Kpi,
} from "@/components/analyze/AnalyzePage";
import { InfoTip, RingSankey, TechCombobox } from "@/components/analyze/parts";
import { useI18n } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { useRadarStore } from "@/lib/radar-store";
import { relationClient } from "@/lib/relation-data";
import { aggregateTrends, technologyHistory, ringMovesCsv, type ChangeEvent } from "@/lib/trends";
import { RINGS, RING_COLOR_VAR } from "@/lib/radar-types";
import { Button } from "@/components/ui/button";
import { AiTrendsPanel } from "@/components/AiTrendsPanel";
import { FeatureGate } from "@/lib/feature-provider";
export const Route = createFileRoute("/_authenticated/trends")({
  staticData: { sitemap: false, feature: "trends" },
  beforeLoad: () => guardFeatureRoute("trends"),
  head: () => ({
    meta: [
      { title: "Technology trends — Tech Radar" },
      {
        name: "description",
        content: "Technology ring movement, monthly distributions and quadrant health.",
      },
      { property: "og:title", content: "Technology trends — Tech Radar" },
      {
        property: "og:description",
        content: "Explore historical radar movement and technology adoption trends.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Trends,
});

function Trends() {
  const { t, tx } = useI18n();
  const { hasRole } = useAuth();
  const { categories } = useRadarStore();
  const catLabel = useCategoryLabel();
  const [selected, setSelected] = useState("");
  const query = useQuery({
    queryKey: ["radar-trends"],
    enabled: hasRole,
    queryFn: async () => {
      // Query private current state rather than the potentially edition-frozen public store.
      const events: ChangeEvent[] = [];
      const items: import("@/lib/radar-types").RadarItem[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await relationClient
          .from("radar_change_events")
          .select("id,item_id,created_at,before,after,reason,source")
          .order("id")
          .range(offset, offset + 999);
        if (error) throw error;
        events.push(...((data ?? []) as ChangeEvent[]));
        if (!data || data.length < 1000) break;
      }
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await relationClient
          .from("radar_items")
          .select("id,data")
          .order("id")
          .range(offset, offset + 999);
        if (error) throw error;
        items.push(...(data ?? []).map((row) => ({ ...row.data, id: row.id })));
        if (!data || data.length < 1000) break;
      }
      return { events, items };
    },
  });
  const result = useMemo(
    () => aggregateTrends(query.data?.items ?? [], query.data?.events ?? []),
    [query.data],
  );
  const items = query.data?.items ?? [];
  const history = technologyHistory(selected, query.data?.events ?? []);
  const names = ringNames(t as never);
  const name = (id: string) => {
    const it = items.find((i) => i.id === id);
    return (it?.name ?? "") || id;
  };
  const exportCsv = () =>
    downloadText(ringMovesCsv(query.data?.events ?? []), "radar-ring-moves.csv");
  const header = {
    path: "/trends",
    title: tx("Trends"),
    description: tx("Patterns and movement across the radar, month by month."),
  };
  if (query.isPending)
    return (
      <AnalyzePage {...header}>
        <AnalyzeSkeleton label={tx("Loading trends")} />
      </AnalyzePage>
    );
  if (query.isError)
    return (
      <AnalyzePage {...header}>
        <ErrorState
          message={tx("We couldn't load the trend data. Check your connection and try again.")}
          onRetry={() => void query.refetch()}
        />
      </AnalyzePage>
    );

  const counts = ringCounts(items);
  const yearAgo = new Date(Date.now() - 365 * 864e5).toISOString();
  const recentMoves = result.moves.filter((m) => m.created_at >= yearAgo).length;
  const maxMoved = Math.max(1, ...result.mostMoved.map((m) => m.count));
  const options = [...new Set([...items.map((i) => i.id), ...result.moves.map((e) => e.item_id)])]
    .map((id) => ({ id, name: name(id) }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <AnalyzePage
      {...header}
      meta={
        <span className="inline-flex items-center gap-1">
          {tx("Rebuilt from recorded changes")}
          <InfoTip
            text={tx(
              "Each month-end is reconstructed from recorded changes and the current radar. Months before the first recorded change aren't available.",
            )}
          />
        </span>
      }
      actions={
        <Button size="sm" variant="outline" onClick={exportCsv}>
          <Download className="size-4" aria-hidden="true" /> {tx("Export ring moves CSV")}
        </Button>
      }
      kpis={
        <>
          <Kpi label={tx("Technologies")} value={items.length} hint={tx("On the radar now")} />
          <Kpi
            label={tx("Moves")}
            value={recentMoves}
            hint={tx("Last 12 months · {n} all time", { n: result.moves.length })}
            delta={{
              value: movesYearOverYear(result.moves).change,
              label: tx("vs the 12 months before"),
            }}
            trend={movesPerMonth(result.moves)}
          />
          <Kpi
            label={`${t("ring.adopt")} / ${t("ring.trial")}`}
            value={`${pct(counts.adopt + counts.trial, items.length)}%`}
            tone="adopt"
          />
          <Kpi label={t("ring.hold")} value={`${pct(counts.hold, items.length)}%`} tone="hold" />
        </>
      }
    >
      <FeatureGate feature="ai_trends">
        <div className="rounded-xl border border-primary/40 bg-primary/5 p-1 shadow-sm">
          <AiTrendsPanel />
        </div>
      </FeatureGate>

      <AnalyzeCard
        id="monthly-ring-heading"
        title={tx("Ring distribution by month")}
        description={tx("How many technologies sat in each ring at the end of every month.")}
      >
        {result.monthly.length >= 2 ? (
          <div className="h-80" dir="ltr" aria-hidden="true">
            <Suspense fallback={chartFallback}>
              <MonthlyRingChart data={result.monthly} ringNames={names} />
            </Suspense>
          </div>
        ) : (
          <SingleMonth row={result.monthly[0]} names={names} />
        )}
        <div className="sr-only">
          <table aria-labelledby="monthly-ring-heading">
            <thead>
              <tr>
                <th scope="col">{tx("Month")}</th>
                {RINGS.map((r) => (
                  <th key={r} scope="col">
                    {names[r]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.monthly.map((row) => (
                <tr key={row.month}>
                  <th scope="row">{row.month}</th>
                  {RINGS.map((r) => (
                    <td key={r}>{row[r]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </AnalyzeCard>

      <div className="grid gap-5 lg:grid-cols-5">
        <AnalyzeCard
          id="ring-flow-heading"
          title={tx("Ring-to-ring flow")}
          description={tx(
            "Every recorded ring move, from the old ring (left) to the new one (right).",
          )}
          className="lg:col-span-3"
        >
          {result.flows.length ? (
            <>
              <RingSankey flows={result.flows} ringName={(r) => names[r]} />
              <ul className="sr-only" aria-labelledby="ring-flow-heading">
                {result.flows.map((f) => (
                  <li key={`${f.from}:${f.to}`}>
                    {names[f.from]} → {names[f.to]}: {f.count}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <EmptyState
              title={tx("No ring moves recorded yet")}
              body={tx("Moves appear here once technologies change ring.")}
            />
          )}
        </AnalyzeCard>
        <AnalyzeCard
          title={tx("Most-moved technologies")}
          description={tx("Ranked by number of ring moves.")}
          className="lg:col-span-2"
        >
          {result.mostMoved.length ? (
            <ol className="space-y-2">
              {result.mostMoved.slice(0, 10).map((r, n) => (
                <li key={r.id} className="flex items-center gap-3 text-sm">
                  <span className="w-5 text-end text-xs tabular-nums text-muted-foreground">
                    {n + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex justify-between gap-2">
                      <Link
                        to="/tech/$itemId"
                        params={{ itemId: r.id }}
                        className="truncate text-foreground hover:underline"
                      >
                        {name(r.id)}
                      </Link>
                      <span className="tabular-nums text-muted-foreground">
                        {r.count === 1 ? tx("1 move") : tx("{n} moves", { n: r.count })}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${(r.count / maxMoved) * 100}%` }}
                      />
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">{tx("No moves yet.")}</p>
          )}
        </AnalyzeCard>
      </div>

      <section aria-labelledby="quadrant-health" className="space-y-3">
        <h2 id="quadrant-health" className="font-semibold text-foreground">
          {tx("Quadrant health")}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {result.quadrants.map((q) => {
            const group = items.filter((i) => i.quadrant === q.quadrant);
            const c = ringCounts(group);
            const color = categories.find((x) => x.id === q.quadrant)?.color;
            return (
              <div
                key={q.quadrant}
                className="rounded-xl border border-border bg-card p-4 shadow-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-2 font-medium text-foreground">
                    {color && (
                      <span className="size-2.5 rounded-full" style={{ background: color }} />
                    )}
                    {catLabel(q.quadrant)}
                  </p>
                  <span className="text-xs text-muted-foreground">
                    {tx("{n} total", { n: q.total })}
                  </span>
                </div>
                <div
                  className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-muted"
                  aria-hidden="true"
                >
                  {RINGS.map((r) => (
                    <div
                      key={r}
                      style={{ width: `${pct(c[r], q.total)}%`, background: RING_COLOR_VAR[r] }}
                    />
                  ))}
                </div>
                <ul className="mt-3 space-y-1 text-xs">
                  {RINGS.map((r) => (
                    <li key={r} className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-muted-foreground">
                        <span
                          className="size-2 rounded-full"
                          style={{ background: RING_COLOR_VAR[r] }}
                        />
                        {names[r]}
                      </span>
                      <span className="tabular-nums text-foreground">
                        {c[r]} · {pct(c[r], q.total)}%
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      <AnalyzeCard
        title={tx("Technology ring history")}
        description={tx("Pick a technology to see each ring it has been in.")}
        actions={<TechCombobox options={options} value={selected} onChange={setSelected} />}
      >
        {history.length ? (
          <>
            <div className="h-72" dir="ltr" aria-hidden="true">
              <Suspense fallback={chartFallback}>
                <RingHistoryChart data={history} ringNames={RINGS.map((r) => names[r])} />
              </Suspense>
            </div>
            <ol className="sr-only" aria-label={tx("Technology ring history")}>
              {history.map((row, i) => (
                <li key={`${row.date}-${i}`}>
                  {row.date} · {names[row.ring]}
                </li>
              ))}
            </ol>
          </>
        ) : (
          <EmptyState
            title={selected ? tx("No ring moves for this technology") : tx("Choose a technology")}
            body={
              selected
                ? tx("It has stayed in the same ring since changes started being recorded.")
                : tx("Use the picker above to see its ring history as a step chart.")
            }
          />
        )}
      </AnalyzeCard>
    </AnalyzePage>
  );
}

/** One month only: a line chart would be scattered points, so show that month's split and say why. */
function SingleMonth({
  row,
  names,
}: {
  row: ({ month: string } & Partial<Record<(typeof RINGS)[number], number>>) | undefined;
  names: Record<string, string>;
}) {
  const { tx } = useI18n();
  const total = RINGS.reduce((s, r) => s + (row?.[r] ?? 0), 0);
  return (
    <div className="space-y-3">
      {row && total > 0 && (
        <>
          <p className="text-sm text-muted-foreground">
            {tx("{month}: {n} technologies", { month: row.month, n: total })}
          </p>
          <div className="flex h-6 w-full overflow-hidden rounded-md" aria-hidden="true">
            {RINGS.map((r) =>
              row[r] ? (
                <span
                  key={r}
                  style={{ width: `${pct(row[r] ?? 0, total)}%`, background: RING_COLOR_VAR[r] }}
                />
              ) : null,
            )}
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {RINGS.map((r) => (
              <li key={r} className="flex items-center gap-1.5">
                <span
                  className="size-2.5 rounded-full"
                  style={{ background: RING_COLOR_VAR[r] }}
                  aria-hidden="true"
                />
                {names[r]} <span className="font-semibold tabular-nums">{row[r] ?? 0}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="text-xs text-muted-foreground">
        {tx("The month-by-month trend appears once there are two months of recorded history.")}
      </p>
    </div>
  );
}
