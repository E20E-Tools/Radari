import { useI18n } from "@/lib/i18n";
import { RINGS, RING_COLOR_VAR, type RadarItem } from "@/lib/radar-types";
import { heatmapWeeks, quarterMoves, sparkPoints } from "@/lib/reports-views";

/**
 * Alternative report drawings (Settings › Appearance › Reports). Each one keeps a text
 * equivalent for screen readers, uses theme tokens and has no motion.
 */

/** Small trend line of daily values; decorative, the number above it carries the meaning. */
export function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  return (
    <svg
      viewBox="0 0 100 24"
      preserveAspectRatio="none"
      className="mt-2 h-6 w-full"
      aria-hidden="true"
    >
      <polyline
        points={sparkPoints(values)}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
        className="text-primary"
      />
    </svg>
  );
}

const LEVEL = ["bg-muted", "bg-primary/20", "bg-primary/40", "bg-primary/65", "bg-primary"];

/** Days as squares in week columns, darker for busier days, with a legend. */
export function DailyHeatmap({ days }: { days: { day: string; total: number }[] }) {
  const { tx } = useI18n();
  const { weeks, max } = heatmapWeeks(days);
  const busiest = days.reduce<{ day: string; total: number } | null>(
    (b, d) => (!b || d.total > b.total ? d : b),
    null,
  );
  return (
    <figure className="mt-2 rounded-md border border-border bg-background p-3">
      <div
        role="img"
        aria-label={tx("Daily activity heatmap: {n} days, busiest {day} with {max} events", {
          n: days.length,
          day: busiest?.day ?? "—",
          max,
        })}
        className="flex gap-1 overflow-x-auto"
      >
        {weeks.map((w, i) => (
          <div key={i} className="grid grid-rows-7 gap-1">
            {w.map((d, j) =>
              d ? (
                <span
                  key={d.day}
                  title={`${d.day}: ${d.total}`}
                  className={`size-3.5 rounded-sm ${LEVEL[d.level]}`}
                />
              ) : (
                <span key={`e${j}`} className="size-3.5" />
              ),
            )}
          </div>
        ))}
      </div>
      <figcaption className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
        {tx("Less")}
        {LEVEL.map((c) => (
          <span key={c} aria-hidden="true" className={`size-3 rounded-sm ${c}`} />
        ))}
        {tx("More")}
      </figcaption>
    </figure>
  );
}

/** One square per technology, grouped by quadrant and coloured by ring. */
export function QuadrantWaffle({
  items,
  quadrants,
  label,
}: {
  items: Pick<RadarItem, "id" | "name" | "quadrant" | "ring">[];
  quadrants: { id: string; name: string }[];
  label: string;
}) {
  const { t } = useI18n();
  return (
    <div className="mt-2 grid gap-3 sm:grid-cols-2">
      {quadrants.map((q) => {
        const inQ = items.filter((i) => i.quadrant === q.id);
        const counts = RINGS.map(
          (r) => `${t(`ring.${r}` as never)} ${inQ.filter((i) => i.ring === r).length}`,
        );
        return (
          <div key={q.id} className="rounded-md border border-border bg-background p-3">
            <div className="mb-2 flex justify-between text-sm">
              <span className="font-medium">{q.name}</span>
              <span className="text-muted-foreground tabular-nums">{inQ.length}</span>
            </div>
            <div
              role="img"
              aria-label={`${q.name} — ${label}: ${counts.join(", ")}`}
              className="flex flex-wrap gap-1"
            >
              {RINGS.flatMap((r) =>
                inQ
                  .filter((i) => i.ring === r)
                  .map((i) => (
                    <span
                      key={i.id}
                      title={`${i.name} · ${t(`ring.${r}` as never)}`}
                      className="size-4 rounded-sm"
                      style={{ backgroundColor: RING_COLOR_VAR[r] }}
                    />
                  )),
              )}
              {inQ.length === 0 && <span className="text-xs text-muted-foreground">—</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Technologies that entered a ring (added or moved) this quarter against last quarter, per
 * quadrant they are in now, as paired bars with numbers.
 */
export function QuarterPairedBars({
  items,
  quadrants,
}: {
  items: Pick<RadarItem, "quadrant" | "history">[];
  quadrants: { id: string; name: string }[];
}) {
  const { tx } = useI18n();
  const rows = quarterMoves(
    items,
    quadrants.map((q) => q.id),
  );
  const max = Math.max(1, ...rows.flatMap((r) => [r.current, r.previous]));
  const name = (id: string) => quadrants.find((q) => q.id === id)?.name ?? id;
  return (
    <div className="mt-2 space-y-3">
      <div className="flex gap-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <span aria-hidden="true" className="size-2.5 rounded-sm bg-primary" />{" "}
          {tx("This quarter")}
        </span>
        <span className="inline-flex items-center gap-1">
          <span aria-hidden="true" className="size-2.5 rounded-sm bg-muted-foreground/40" />{" "}
          {tx("Last quarter")}
        </span>
      </div>
      <dl className="space-y-2">
        {rows.map((r) => (
          <div
            key={r.quadrant}
            className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] items-center gap-3 text-sm"
          >
            <dt className="truncate">{name(r.quadrant)}</dt>
            <dd className="m-0 space-y-1">
              {(
                [
                  ["current", r.current, "bg-primary", tx("This quarter")],
                  ["previous", r.previous, "bg-muted-foreground/40", tx("Last quarter")],
                ] as const
              ).map(([k, n, cls, label]) => (
                <span key={k} className="flex items-center gap-2">
                  <span
                    className="h-2.5 rounded-sm"
                    style={{ width: `${(n / max) * 100}%`, minWidth: n ? 4 : 0 }}
                  >
                    <span className={`block h-full rounded-sm ${cls}`} />
                  </span>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {n}
                    <span className="sr-only"> {label}</span>
                  </span>
                </span>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
