import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, HeartPulse } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PhoneSort } from "@/components/PhoneSort";
import { RingPill } from "@/components/analyze/AnalyzePage";
import {
  sortHealthRows,
  type HealthBand,
  type HealthScore,
  type HealthSortKey,
} from "@/lib/health-score";
import type { RadarItem } from "@/lib/radar-types";
import { useHealthScores } from "./use-health-scores";

const BAND: Record<HealthBand, { label: string; tone: string }> = {
  good: { label: "Good", tone: "bg-primary/15 text-foreground" },
  fair: { label: "Fair", tone: "bg-warning/15 text-foreground" },
  poor: { label: "Poor", tone: "bg-destructive/15 text-destructive" },
};

export function HealthBadge({ health }: { health: HealthScore }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ${BAND[health.band].tone}`}
    >
      {health.score}/100 · {BAND[health.band].label}
    </span>
  );
}

/** Breakdown table: one row per factor, with what was found and the points it earned. */
export function HealthBreakdown({ health }: { health: HealthScore }) {
  return (
    <table className="w-full text-xs">
      <caption className="sr-only">Health score breakdown</caption>
      <thead className="text-muted-foreground">
        <tr>
          <th scope="col" className="py-1 text-start font-medium">
            Factor
          </th>
          <th scope="col" className="py-1 text-start font-medium">
            Found
          </th>
          <th scope="col" className="py-1 text-end font-medium">
            Points
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {health.factors.map((f) => (
          <tr key={f.key}>
            <th scope="row" className="py-1.5 pe-2 text-start font-medium text-foreground">
              {f.label}
            </th>
            <td className="py-1.5 pe-2 text-muted-foreground">{f.detail}</td>
            <td className="py-1.5 text-end tabular-nums text-foreground">
              {f.share === null ? "—" : `${Math.round(f.points)} / ${f.weight}`}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Technology page card. Renders nothing when the service is off or the viewer is signed out. */
export function HealthScoreCard({ item }: { item: RadarItem }) {
  const list = useMemo(() => [item], [item]);
  const scores = useHealthScores(list);
  const health = scores?.get(item.id);
  if (!health) return null;
  return (
    <section
      aria-labelledby="health-score-title"
      className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm"
      data-testid="health-score"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 id="health-score-title" className="flex items-center gap-2 font-semibold">
          <HeartPulse className="size-4 text-muted-foreground" aria-hidden="true" />
          Health score
        </h3>
        <HealthBadge health={health} />
      </div>
      <HealthBreakdown health={health} />
      <p className="text-xs text-muted-foreground">
        Worked out from the record each time; it cannot be edited. Factors without data are not
        counted and the others are scaled to 100.
      </p>
    </section>
  );
}

/** Dashboard list of every technology with its score, sortable by score or name. */
export function HealthScoreList({ items }: { items: readonly RadarItem[] }) {
  const scores = useHealthScores(items);
  const [sort, setSort] = useState<{ key: HealthSortKey; dir: "asc" | "desc" }>({
    key: "score",
    dir: "asc",
  });
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const rows = useMemo(
    () =>
      scores
        ? sortHealthRows(
            items.flatMap((item) => {
              const health = scores.get(item.id);
              return health ? [{ item, health }] : [];
            }),
            sort.key,
            sort.dir,
          )
        : [],
    [items, scores, sort],
  );
  if (!scores) return null;
  const shown = all ? rows : rows.slice(0, 15);
  const header = (key: HealthSortKey, label: string, align: "start" | "end") => {
    const active = sort.key === key;
    const Icon = sort.dir === "asc" ? ArrowUp : ArrowDown;
    return (
      <th
        scope="col"
        className={align === "end" ? "py-1 text-end font-medium" : "py-1 text-start font-medium"}
        aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
      >
        <button
          type="button"
          className="inline-flex min-h-6 items-center gap-1 hover:text-foreground"
          onClick={() =>
            setSort((s) => ({
              key,
              dir: s.key === key && s.dir === "asc" ? "desc" : "asc",
            }))
          }
        >
          {label}
          {active && <Icon className="size-3" aria-hidden />}
          <span className="sr-only">
            {active ? `, sorted ${sort.dir === "asc" ? "ascending" : "descending"}` : ", sort"}
          </span>
        </button>
      </th>
    );
  };
  return (
    <section
      aria-labelledby="health-list-title"
      className="space-y-3 rounded-xl border border-border bg-card p-4 text-card-foreground"
      data-testid="health-score-list"
    >
      <h2 id="health-list-title" className="flex items-center gap-2 text-base font-semibold">
        <HeartPulse className="size-4 text-muted-foreground" aria-hidden />
        Technology health scores
        <span className="text-sm font-normal text-muted-foreground tabular-nums">
          ({rows.length})
        </span>
      </h2>
      <p className="text-xs text-muted-foreground">
        0–100 from review freshness, owner, security status, teams using it, documentation and end
        of support. Open a row to see how the score was reached.
      </p>
      <PhoneSort
        options={[
          { value: "name", label: "Technology" },
          { value: "score", label: "Score" },
        ]}
        col={sort.key}
        asc={sort.dir === "asc"}
        onChange={(key, asc) => setSort({ key, dir: asc ? "asc" : "desc" })}
      />
      <div className="overflow-x-auto">
        <table className="table-stack w-full text-sm">
          <caption className="sr-only">Technology health scores</caption>
          <thead className="text-xs text-muted-foreground">
            <tr>
              {header("name", "Technology", "start")}
              <th scope="col" className="py-1 text-start font-medium">
                Ring
              </th>
              {header("score", "Score", "end")}
              <th scope="col" className="py-1 text-end font-medium">
                <span className="sr-only">Breakdown</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {shown.map(({ item, health }) => (
              <HealthRowView
                key={item.id}
                item={item}
                health={health}
                open={open === item.id}
                onToggle={() => setOpen((o) => (o === item.id ? null : item.id))}
              />
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 15 && (
        <Button size="sm" variant="outline" onClick={() => setAll((a) => !a)}>
          {all ? "Show fewer" : `Show all ${rows.length}`}
        </Button>
      )}
    </section>
  );
}

function HealthRowView({
  item,
  health,
  open,
  onToggle,
}: {
  item: RadarItem;
  health: HealthScore;
  open: boolean;
  onToggle: () => void;
}) {
  const panel = `health-${item.id}`;
  return (
    <>
      <tr>
        <td className="py-1.5 pe-2">
          <Link
            to="/tech/$itemId"
            params={{ itemId: item.id }}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {item.name}
          </Link>
        </td>
        <td className="py-1.5 pe-2">
          <RingPill ring={item.ring} />
        </td>
        <td className="py-1.5 text-end">
          <HealthBadge health={health} />
        </td>
        <td className="py-1.5 ps-2 text-end">
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={open}
            aria-controls={panel}
            onClick={onToggle}
          >
            {open ? "Hide" : "Why"}
            <span className="sr-only"> health score for {item.name}</span>
          </Button>
        </td>
      </tr>
      {open && (
        <tr id={panel}>
          <td colSpan={4} className="bg-muted/30 px-2 pb-2">
            <HealthBreakdown health={health} />
          </td>
        </tr>
      )}
    </>
  );
}
