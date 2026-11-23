import { HISTORY_CSV_HEADER, historyRows } from "@/lib/item-moves";
import { safeCsvCell } from "@/lib/item-field-rules";
import { downloadText } from "@/lib/analyze";
import { riyadhDate } from "@/lib/evaluation-reminder";
import { guardFeatureRoute } from "@/lib/feature-provider";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { RadarChart } from "@/components/RadarChart";
import { useBlips } from "@/lib/radar-geometry";
import { ItemDetail } from "@/components/ItemDetail";
import { snapshotAt } from "@/lib/snapshot";
import { useCategoryLabel, useRadarStore } from "@/lib/radar-store";
import { historyYears } from "@/lib/history-period";
import { periodSteps, snapshotDiff, stepIndex, type Granularity } from "@/lib/analyze";
import { RING_COLOR_VAR, type RadarItem, type RingId } from "@/lib/radar-types";
import { useI18n, type UiText } from "@/lib/i18n";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Download,
  LogIn,
  LogOut,
  Pause,
  Play,
} from "lucide-react";
import { PrintPdfButton } from "@/components/PrintPdfButton";
import { AnalyzeCard, AnalyzePage, RingPill } from "@/components/analyze/AnalyzePage";
import { InfoTip } from "@/components/analyze/parts";

export const Route = createFileRoute("/history")({
  staticData: { sitemap: true },
  beforeLoad: () => guardFeatureRoute("history"),
  head: () => ({
    meta: [
      { title: "Radar History — Tech Radar" },
      { name: "description", content: "See how the technology radar looked on any past date." },
      { property: "og:title", content: "Radar History — Tech Radar" },
      {
        property: "og:description",
        content: "See how the technology radar looked on any past date.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: HistoryPage,
});

const GRANULARITY: { id: Granularity; label: UiText }[] = [
  { id: "year", label: "Year" },
  { id: "quarter", label: "Quarter" },
  { id: "month", label: "Month" },
  { id: "week", label: "Week" },
];

function HistoryPage() {
  const { items, settings } = useRadarStore();
  const { t, tx } = useI18n();
  const catLabel = useCategoryLabel();
  const [today] = useState(() => riyadhDate(new Date()));
  const [granularity, setGranularity] = useState<Granularity>("month");
  const firstYear = historyYears(items, today).at(-1) ?? Number(today.slice(0, 4));
  const steps = useMemo(
    () => periodSteps(firstYear, today, granularity),
    [firstYear, today, granularity],
  );
  const [index, setIndex] = useState<number | null>(null);
  const cur = Math.min(index ?? steps.length - 1, steps.length - 1);
  const [compare, setCompare] = useState(false);
  const [baseIndex, setBaseIndex] = useState<number | null>(null);
  const base = compare ? Math.min(baseIndex ?? 0, steps.length - 1) : cur - 1;
  const [playing, setPlaying] = useState(false);
  const [selected, setSelected] = useState<RadarItem | null>(null);
  const step = steps[cur]!;
  const snapshot = useMemo(() => snapshotAt(items, step.end), [items, step.end]);
  const baseSnap = useMemo(
    () => (base >= 0 && steps[base] ? snapshotAt(items, steps[base]!.end) : []),
    [items, steps, base],
  );
  const diff = useMemo(() => snapshotDiff(baseSnap, snapshot), [baseSnap, snapshot]);
  const changedIds = useMemo(
    () => new Set([...diff.entered.map((i) => i.id), ...diff.moved.map((m) => m.item.id)]),
    [diff],
  );
  const dimmed = useMemo(
    () =>
      compare ? new Set(snapshot.filter((i) => !changedIds.has(i.id)).map((i) => i.id)) : null,
    [compare, snapshot, changedIds],
  );
  const blips = useBlips(snapshot);
  const size = settings.size ?? 100;

  useEffect(() => {
    if (!playing) return;
    if (cur >= steps.length - 1) {
      setPlaying(false);
      return;
    }
    const id = window.setTimeout(() => setIndex(stepIndex(cur, steps.length, 1)), 1200);
    return () => window.clearTimeout(id);
  }, [playing, cur, steps.length]);

  const go = (n: number) => {
    setIndex(n);
    setSelected(null);
  };
  const ring = (r: RingId) => t(`ring.${r}` as never);
  const baseLabel = base >= 0 ? steps[base]?.label : null;

  return (
    <AnalyzePage
      path="/history"
      title={tx("History")}
      description={tx("How the radar looked in past periods, and what changed.")}
      meta={
        <span className="inline-flex items-center gap-1">
          {tx("Approximate snapshot")}
          <InfoTip
            text={tx(
              "Inferred from each technology's current history; technologies that were deleted don't appear.",
            )}
          />
        </span>
      }
      actions={
        <span className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={!items.length}
            onClick={() =>
              downloadText(
                "\uFEFF" +
                  [HISTORY_CSV_HEADER, ...historyRows(items, catLabel)]
                    .map((r) => r.map(safeCsvCell).join(","))
                    .join("\n") +
                  "\n",
                `movement-history-${today}.csv`,
              )
            }
          >
            <Download className="size-4" aria-hidden="true" />
            {tx("Movement history (CSV)")}
          </Button>
          <PrintPdfButton title={tx("Radar history")} />
        </span>
      }
    >
      <AnalyzeCard className="print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="radiogroup"
            aria-label={tx("Period length")}
            className="flex rounded-lg border border-border p-0.5"
          >
            {GRANULARITY.map((g) => (
              <button
                key={g.id}
                type="button"
                role="radio"
                aria-checked={granularity === g.id}
                onClick={() => {
                  setGranularity(g.id);
                  setIndex(null);
                  setBaseIndex(null);
                  setPlaying(false);
                }}
                className={`min-h-9 rounded-md px-3 text-sm ${granularity === g.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
              >
                {tx(g.label)}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon"
              aria-label={tx("Previous period")}
              disabled={cur <= 0}
              onClick={() => go(stepIndex(cur, steps.length, -1))}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (!playing && cur >= steps.length - 1) setIndex(0);
                setPlaying((p) => !p);
              }}
              aria-pressed={playing}
            >
              {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
              {playing ? tx("Pause") : tx("Play")}
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label={tx("Next period")}
              disabled={cur >= steps.length - 1}
              onClick={() => go(stepIndex(cur, steps.length, 1))}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
          <label className="flex items-center gap-2 text-sm text-foreground">
            <Switch checked={compare} onCheckedChange={setCompare} />
            {tx("Compare two dates")}
          </label>
        </div>
        <div className="mt-4">
          <input
            type="range"
            min={0}
            max={Math.max(0, steps.length - 1)}
            value={cur}
            onChange={(e) => go(Number(e.target.value))}
            aria-label={tx("Snapshot period")}
            aria-valuetext={step.label}
            className="w-full accent-primary"
          />
          <div className="mt-1 flex justify-between text-xs text-muted-foreground">
            <span>{steps[0]?.label}</span>
            <span className="font-medium text-foreground">{step.label}</span>
            <span>{steps.at(-1)?.label}</span>
          </div>
        </div>
        {compare && (
          <label className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            {tx("Compare with")}
            <select
              value={base}
              onChange={(e) => setBaseIndex(Number(e.target.value))}
              className="h-10 rounded-md border border-input bg-background px-2 text-foreground"
            >
              {steps.map((s, n) => (
                <option key={s.key} value={n}>
                  {s.label}
                </option>
              ))}
            </select>
            <span className="text-xs text-muted-foreground">
              {tx("Changed technologies stay bright.")}
            </span>
          </label>
        )}
      </AnalyzeCard>

      <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
        {step.start} – {step.end} · {tx("Radar as of {date}", { date: step.end })} ·{" "}
        {t("results", { n: snapshot.length })}
      </p>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div
          className="w-full rounded-xl border border-border bg-card p-4 shadow-sm"
          style={{ maxWidth: `${55.08 * (size / 100)}rem` }}
        >
          <RadarChart blips={blips} onSelect={setSelected} highlightId={null} dimmedIds={dimmed} />
        </div>
        <AnalyzeCard
          id="history-changes"
          title={baseLabel ? tx("Changes since {period}", { period: baseLabel }) : tx("Changes")}
          description={baseLabel ? undefined : tx("This is the earliest period available.")}
          className="self-start"
        >
          {baseLabel && !diff.entered.length && !diff.moved.length && !diff.left.length ? (
            <p className="text-sm text-muted-foreground">
              {tx("Nothing changed between these periods.")}
            </p>
          ) : (
            <div className="space-y-4 text-sm">
              {[
                {
                  title: tx("Entered"),
                  icon: LogIn,
                  list: diff.entered.map((i) => ({
                    i,
                    from: null as RingId | null,
                    text: ring(i.ring),
                  })),
                },
                {
                  title: tx("Moved"),
                  icon: ArrowRight,
                  list: diff.moved.map((m) => ({
                    i: m.item,
                    from: m.from as RingId | null,
                    text: ring(m.to),
                  })),
                },
                {
                  title: tx("Left"),
                  icon: LogOut,
                  list: diff.left.map((i) => ({
                    i,
                    from: null as RingId | null,
                    text: ring(i.ring),
                  })),
                },
              ]
                .filter((g) => g.list.length)
                .map((g) => (
                  <div key={g.title}>
                    <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      <g.icon className="size-3.5" aria-hidden="true" />
                      {g.title} ({g.list.length})
                    </h3>
                    <ul className="space-y-1.5">
                      {g.list.map((e) => (
                        <li key={e.i.id} className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-foreground">{e.i.name ?? ""}</span>
                          <span className="text-xs text-muted-foreground">
                            {catLabel(e.i.quadrant)}
                          </span>
                          <span className="ms-auto flex items-center gap-1">
                            {e.from && (
                              <>
                                <RingPill ring={e.from} />
                                <ArrowRight
                                  className="size-3"
                                  style={{ color: RING_COLOR_VAR[e.i.ring] }}
                                  aria-label={tx("to")}
                                />
                              </>
                            )}
                            <RingPill ring={e.i.ring} label={e.text} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
            </div>
          )}
        </AnalyzeCard>
      </div>

      <ItemDetail item={selected} frozen onClose={() => setSelected(null)} />
    </AnalyzePage>
  );
}
