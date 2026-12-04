import { riyadhToday } from "@/lib/riyadh-date";
import { lazy, Suspense, useMemo, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Clock, LogIn, LogOut } from "lucide-react";
import { snapshotAt } from "@/lib/snapshot";
import { useRadarStore, useCategoryLabel } from "@/lib/radar-store";
import { useI18n, type UiText, ringKey } from "@/lib/i18n";
import { RING_COLOR_VAR, type RingId } from "@/lib/radar-types";
import {
  groupByMonth,
  periodSteps,
  timelineKind,
  toggleIn,
  type TimelineKind,
} from "@/lib/analyze";
import { AnalyzeCard, EmptyState, RingPill } from "@/components/analyze/AnalyzePage";

const QuadrantAreaChart = lazy(() =>
  import("@/components/trends-charts").then((m) => ({ default: m.QuadrantAreaChart })),
);

interface Change {
  date: string;
  kind: TimelineKind;
  id: string;
  name: string;
  quadrant: string;
  from?: RingId | undefined;
  to: RingId;
  note: string;
}

const KIND: Record<TimelineKind, { label: UiText; icon: typeof LogIn }> = {
  in: { label: "Entered", icon: LogIn },
  up: { label: "Moved in", icon: ArrowUpRight },
  down: { label: "Moved out", icon: ArrowDownRight },
  out: { label: "Left", icon: LogOut },
};

export function TimelineView() {
  const { items, categories } = useRadarStore();
  const catLabel = useCategoryLabel();
  const { t, tx, fmtDate } = useI18n();
  const [quadrants, setQuadrants] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [today] = useState(() => riyadhToday());
  const ring = (r: RingId) => t(ringKey(r));

  const changes = useMemo(() => {
    const out: Change[] = [];
    for (const i of items) {
      const h = [...i.history].sort((a, b) => a.date.localeCompare(b.date));
      h.forEach((e, n) => {
        const prev = h[n - 1];
        const kind = timelineKind(prev?.ring, e.ring);
        if (!kind) return;
        out.push({
          date: e.date,
          kind,
          id: i.id,
          name: i.name ?? "",
          quadrant: i.quadrant,
          from: prev?.ring,
          to: e.ring,
          note: e.note ?? "",
        });
      });
    }
    return out;
  }, [items]);

  const first = changes.reduce((m, c) => (c.date < m ? c.date : m), today);
  const series = useMemo(() => {
    if (!changes.length) return [];
    const from = first.slice(0, 7) + "-01";
    const steps = (g: "month" | "week") =>
      periodSteps(Number(first.slice(0, 4)), today, g).filter((s) => s.end >= from);
    // Short histories get weekly points so the chart shows a real shape.
    const months = steps("month");
    return (months.length < 4 ? steps("week") : months).map((s) => {
      const snap = snapshotAt(items, s.end).filter((i) => i.ring !== "hold");
      const row: Record<string, number | string> = { label: s.label };
      for (const c of categories) row[c.id] = snap.filter((i) => i.quadrant === c.id).length;
      return row;
    });
  }, [changes.length, first, today, items, categories]);

  const color = (i: number) => categories[i]?.color || `hsl(${(i * 83) % 360} 70% 55%)`;
  const latest = series.at(-1);
  const needle = q.trim().toLowerCase();
  const visible = changes.filter(
    (c) =>
      (!quadrants.length || quadrants.includes(c.quadrant)) &&
      (!needle || c.name.toLowerCase().includes(needle) || c.note.toLowerCase().includes(needle)),
  );
  const groups = groupByMonth(visible);

  if (!changes.length)
    return (
      <EmptyState
        icon={Clock}
        title={tx("No recorded changes yet")}
        body={tx("Entries, exits and ring moves appear here as soon as technologies change.")}
      />
    );

  return (
    <div className="space-y-5">
      <AnalyzeCard
        id="timeline-chart"
        title={tx("Active technologies per quadrant")}
        description={tx("Technologies outside Hold at the end of each period.")}
      >
        <div
          data-report-visual="Active technologies over time"
          className="h-80"
          dir="ltr"
          aria-hidden="true"
        >
          <Suspense
            fallback={
              <div className="h-full animate-pulse rounded-md motion-reduce:animate-none bg-muted/40" />
            }
          >
            <QuadrantAreaChart
              data={series}
              series={categories.map((c, n) => ({
                key: c.id,
                name: catLabel(c.id),
                color: color(n),
                dim: quadrants.length > 0 && !quadrants.includes(c.id),
              }))}
            />
          </Suspense>
        </div>
        <div className="sr-only">
          <table aria-labelledby="timeline-chart">
            <thead>
              <tr>
                <th scope="col">{tx("Month")}</th>
                {categories.map((c) => (
                  <th key={c.id} scope="col">
                    {catLabel(c.id)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {series.map((row) => (
                <tr key={String(row["label"])}>
                  <th scope="row">{row["label"]}</th>
                  {categories.map((c) => (
                    <td key={c.id}>{row[c.id]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5 print:hidden">
          {categories.map((c, n) => {
            const on = quadrants.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                onClick={() => setQuadrants((prev) => toggleIn(prev, c.id))}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs ${on ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:bg-accent"}`}
              >
                <span className="size-2.5 rounded-full" style={{ background: color(n) }} />
                {catLabel(c.id)}
                <span className="tabular-nums opacity-70">{latest?.[c.id] ?? 0}</span>
              </button>
            );
          })}
        </div>
      </AnalyzeCard>

      <AnalyzeCard
        title={tx("Entries, exits and moves")}
        description={tx("{n} of {total} changes", { n: visible.length, total: changes.length })}
        actions={
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tx("Search changes")}
            aria-label={tx("Search changes")}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground sm:w-64 print:hidden"
          />
        }
      >
        {!groups.length ? (
          <p className="text-sm text-muted-foreground">{tx("No changes match.")}</p>
        ) : (
          <div className="space-y-6">
            {groups.map((g) => (
              <section key={g.month} aria-label={g.month}>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {fmtDate(`${g.month}-01T00:00:00Z`, {
                    month: "long",
                    year: "numeric",
                    timeZone: "UTC",
                  })}
                </h3>
                <ol className="relative space-y-3 border-s border-border ps-5">
                  {g.rows.map((c, n) => {
                    const K = KIND[c.kind];
                    return (
                      <li
                        key={`${c.id}-${c.date}-${n}`}
                        className="relative break-inside-avoid text-sm"
                      >
                        <span
                          className="absolute -start-[1.85rem] top-0 grid size-6 place-items-center rounded-full border-2 bg-card"
                          style={{ borderColor: RING_COLOR_VAR[c.to] }}
                        >
                          <K.icon className="size-3 text-foreground" aria-hidden="true" />
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs text-muted-foreground">{c.date}</span>
                          <span className="text-xs font-medium text-muted-foreground">
                            {tx(K.label)}
                          </span>
                          <strong className="text-foreground">{c.name}</strong>
                          {c.from && <RingPill ring={c.from} label={ring(c.from)} />}
                          {c.from && <span aria-label={tx("to")}>→</span>}
                          <RingPill ring={c.to} label={ring(c.to)} />
                          <span className="text-xs text-muted-foreground">
                            {catLabel(c.quadrant)}
                          </span>
                        </div>
                        {c.note && <p className="mt-0.5 text-xs text-muted-foreground">{c.note}</p>}
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}
          </div>
        )}
      </AnalyzeCard>
    </div>
  );
}
