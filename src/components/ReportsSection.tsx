import {
  DailyHeatmap,
  QuadrantWaffle,
  QuarterPairedBars,
  Sparkline,
} from "@/components/ReportViews";
import { useReportsViews } from "@/components/use-reports-views";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { downloadFullCsv } from "@/lib/reports.functions";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { RadarChart } from "@/components/RadarChart";
import { useBlips } from "@/lib/radar-geometry";
import { useRadarStore, useCategoryLabel } from "@/lib/radar-store";
import { useI18n } from "@/lib/i18n";
import { RINGS, RING_COLOR_VAR, type RadarItem } from "@/lib/radar-types";
import {
  coverage,
  fetchMetrics,
  presetRange,
  toCsv,
  trackingStale,
  validRange,
  type Metrics,
  type Preset,
  type Range,
} from "@/lib/metrics";

import { snapshotAt } from "@/lib/snapshot";
import { formatDateTime } from "@/lib/format-date";

const box = "mt-8 rounded-xl border border-border bg-card/60 p-5";

export function ReportsSection({
  hidePastRadar = false,
  reportItems,
}: { hidePastRadar?: boolean; reportItems?: RadarItem[] } = {}) {
  const { hasRole } = useAuth();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const fullExport = async () => {
    setExporting(true);
    setExportError(false);
    try {
      const csv = await downloadFullCsv();
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "radar-full.csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  };
  const { items: storeItems, categories } = useRadarStore();
  const items = reportItems ?? storeItems;
  const catLabel = useCategoryLabel();
  const { t, tx, tl } = useI18n();
  const views = useReportsViews();
  const quadrantNames = categories.map((c) => ({ id: c.id, name: tl(catLabel(c.id)) }));

  const dates = useMemo(
    () => [...new Set(items.flatMap((i) => i.history.map((h) => h.date)))].sort(),
    [items],
  );
  const [date, setDate] = useState("");
  const snapshot = useMemo(() => (date ? snapshotAt(items, date) : items), [items, date]);
  const blips = useBlips(snapshot);

  const changes = useMemo(() => {
    const byPeriod = new Map<string, Record<string, number>>();
    for (const i of items)
      for (const h of i.history) {
        const p = h.date.slice(0, 7);
        const row = byPeriod.get(p) ?? {};
        row[i.quadrant] = (row[i.quadrant] ?? 0) + 1;
        byPeriod.set(p, row);
      }
    return [...byPeriod].sort(([a], [b]) => a.localeCompare(b));
  }, [items]);

  const max = Math.max(
    1,
    ...categories.map((c) => items.filter((i) => i.quadrant === c.id).length),
  );

  return (
    <section className={box}>
      <h2 className="text-lg font-semibold text-foreground">{tx("Reports")}</h2>
      {hasRole && !reportItems && (
        <Button
          variant="outline"
          size="sm"
          disabled={exporting}
          onClick={() => void fullExport()}
          type="button"
          className="mt-3"
        >
          {tx("Full CSV")}
        </Button>
      )}
      {exportError && (
        <p role="alert" className="text-sm text-destructive">
          {tx("Export failed")}
        </p>
      )}

      <h3 className="mt-4 text-sm font-semibold text-muted-foreground">
        {tx("Technologies per quadrant")}
      </h3>
      {views.mix === "waffle" ? (
        <QuadrantWaffle
          items={items}
          quadrants={quadrantNames}
          label={tx("Technologies per quadrant")}
        />
      ) : (
        <>
          <div className="mt-2 space-y-2">
            {categories.map((c) => {
              const inQ = items.filter((i) => i.quadrant === c.id);
              return (
                <div key={c.id} className="flex items-center gap-3 text-sm">
                  <span className="w-48 shrink-0 truncate text-foreground">
                    {tl(catLabel(c.id))}
                  </span>
                  <div
                    className="flex h-4 flex-1 overflow-hidden rounded bg-muted"
                    style={{ maxWidth: `${(inQ.length / max) * 100}%` }}
                  >
                    {RINGS.map((r) => {
                      const n = inQ.filter((i) => i.ring === r).length;
                      return n ? (
                        <div
                          key={r}
                          title={`${t(`ring.${r}` as never)}: ${n}`}
                          style={{ flex: n, backgroundColor: RING_COLOR_VAR[r] }}
                        />
                      ) : null;
                    })}
                  </div>
                  <span className="w-8 text-end font-semibold text-foreground">{inQ.length}</span>
                </div>
              );
            })}
          </div>
          <div className="mt-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
            {RINGS.map((r) => (
              <span key={r} className="inline-flex items-center gap-1">
                <span
                  className="size-2 rounded-full"
                  style={{ backgroundColor: RING_COLOR_VAR[r] }}
                />{" "}
                {t(`ring.${r}` as never)}
              </span>
            ))}
          </div>
        </>
      )}
      {views.quarterCompare && (
        <>
          <h3 className="mt-6 text-sm font-semibold text-muted-foreground">
            {tx("Entered a ring: this quarter and last quarter")}
          </h3>
          <QuarterPairedBars items={items} quadrants={quadrantNames} />
        </>
      )}

      <h3 className="mt-6 text-sm font-semibold text-muted-foreground">
        {tx("Changes over time (by quadrant)")}
      </h3>
      {changes.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{tx("No change history yet.")}</p>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="table-stack w-full text-sm">
            <thead>
              <tr className="text-muted-foreground">
                <th className="py-1 text-start font-medium">{tx("Month")}</th>
                {categories.map((c) => (
                  <th key={c.id} className="py-1 text-center font-medium">
                    {tl(catLabel(c.id))}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {changes.map(([p, row]) => (
                <tr key={p} className="border-t border-border text-foreground">
                  <td className="py-1">{p}</td>
                  {categories.map((c) => (
                    <td key={c.id} className="py-1 text-center">
                      {row[c.id] ?? "–"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!hidePastRadar && (
        <>
          <h3 className="mt-6 text-sm font-semibold text-muted-foreground">
            {tx("Radar at a past date (approximate)")}
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {tx(
              "Approximate reconstruction from current technology history; deleted technologies are not included.",
            )}
          </p>
          <select
            className="mt-2 rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
            value={date}
            aria-label={tx("Past radar date")}
            onChange={(e) => setDate(e.target.value)}
          >
            <option value="">{tx("Today (current)")}</option>
            {dates.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <div className="mx-auto mt-3 max-w-2xl">
            <RadarChart blips={blips} onSelect={() => undefined} highlightId={null} />
          </div>
        </>
      )}
    </section>
  );
}

interface EventRow {
  id: string;
  kind: string;
  query: string | null;
  created_at: string;
}

function Bars({ series }: { series: Metrics["series"] }) {
  const { tx } = useI18n();
  const max = Math.max(1, ...series.map((s) => s.views + s.searches + s.tech_views));
  return (
    <div
      className="mt-2 flex h-32 items-end gap-px rounded-md border border-border bg-background p-2"
      role="img"
      aria-label={tx("Daily chart")}
    >
      {series.map((s) => {
        const total = s.views + s.searches + s.tech_views;
        return (
          <div
            key={s.day}
            title={`${s.day}: ${s.views} / ${s.searches} / ${s.tech_views}`}
            className="flex flex-1 flex-col justify-end"
            style={{ height: "100%" }}
          >
            <div
              className="w-full rounded-t-sm bg-primary/80"
              style={{ height: `${(total / max) * 100}%`, minHeight: total ? 2 : 0 }}
            />
          </div>
        );
      })}
    </div>
  );
}

export function VisitorsSection() {
  const { tx } = useI18n();
  const { items } = useRadarStore();
  const tz = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", []);
  const [preset, setPreset] = useState<Preset | "custom">(30);
  const [range, setRange] = useState<Range>(() => presetRange(30, new Date(), tz));
  const [m, setM] = useState<Metrics | null>(null);
  const [err, setErr] = useState("");
  const [latest, setLatest] = useState<EventRow[]>([]);
  const [tech, setTech] = useState("");

  useEffect(() => {
    if (!validRange(range)) {
      setErr("Invalid range (up to 2 years).");
      return;
    }
    setErr("");
    fetchMetrics(range, tz)
      .then(setM)
      .catch((e: Error) => setErr(e.message));
  }, [range, tz]);
  useEffect(() => {
    void supabase
      .from("radar_events")
      .select("id, kind, query, created_at")
      .order("created_at", { ascending: false })
      .limit(10)
      .then(({ data }) => setLatest((data ?? []) as EventRow[]));
  }, []);

  const name = (id: string) => items.find((i) => i.id === id)?.name ?? id;
  const pick = (p: Preset) => {
    setPreset(p);
    setRange(presetRange(p, new Date(), tz));
  };
  const cov = m ? coverage(m, range) : "none";
  const stale = m ? trackingStale(m.retention.last_event, new Date()) : false;
  const techSeries = useMemo(() => {
    if (!m || !tech) return null;
    const by = new Map(
      m.tech_series.filter((r) => r.item_id === tech).map((r) => [r.day, r.views]),
    );
    return m.series.map((s) => ({
      day: s.day,
      views: 0,
      searches: 0,
      tech_views: by.get(s.day) ?? 0,
    }));
  }, [m, tech]);

  const exportRows = (): [string[], (string | number)[][]] => [
    ["day", "radar_opens", "searches", "technology_views"],
    (m?.series ?? []).map((s) => [s.day, s.views, s.searches, s.tech_views]),
  ];
  const file = `visitors_${range.from}_${range.to}`;
  const csv = () => {
    const [h, r] = exportRows();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + toCsv(h, r)], { type: "text/csv" }));
    a.download = `${file}.csv`;
    a.click();
  };
  const xlsx = () => {
    const [h, r] = exportRows();
    void import("@/lib/report-export").then(({ exportExcel }) =>
      exportExcel(
        [
          { name: "Daily", headers: h, rows: r },
          {
            name: "Technologies",
            headers: ["technology", "views"],
            rows: (m?.top_technologies ?? []).map((t) => [name(t.item_id), t.views]),
          },
        ] as never,
        file,
      ),
    );
  };

  const card = "rounded-lg border border-border bg-background p-3";
  const views = useReportsViews();
  // Daily series behind the three figures that have one (for "Cards with trend").
  const trend: Record<string, number[]> = m
    ? {
        "Radar opens (page views)": m.series.map((s) => s.views),
        "Technology page views": m.series.map((s) => s.tech_views),
        Searches: m.series.map((s) => s.searches),
      }
    : {};
  const cards: [string, number | string, string][] = m
    ? [
        ["Radar opens (page views)", m.hourly.views, "once per visitor per 30 min"],
        ["Technology page views", m.hourly.tech_views, ""],
        ["Searches", m.hourly.searches, ""],
        ["Est. unique visitors", m.daily_utc.unique_visitors_est, "sum of UTC days"],
        ["Real signed-in users", m.signed_in_users, "from sign-ins"],
        [
          "All received events",
          m.daily_utc.views +
            m.daily_utc.searches +
            m.daily_utc.tech_views +
            m.daily_utc.duplicates +
            m.daily_utc.throttled +
            m.daily_utc.rejected,
          "incl. duplicates/rejected",
        ],
      ]
    : [];

  return (
    <section className={box}>
      <h2 className="text-lg font-semibold text-foreground">{tx("Visitors & searches")}</h2>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {([7, 30, 90] as Preset[]).map((p) => (
          <Button
            variant="outline"
            size="sm"
            aria-pressed={preset === p}
            key={p}
            onClick={() => pick(p)}
            type="button"
          >
            {`${p} days`}
          </Button>
        ))}
        <Button
          variant="outline"
          size="sm"
          aria-pressed={preset === "custom"}
          onClick={() => setPreset("custom")}
          type="button"
        >
          {tx("Custom")}
        </Button>
        {preset === "custom" && (
          <>
            <input
              type="date"
              aria-label={tx("From")}
              value={range.from}
              onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))}
              className="rounded-md border border-input bg-background px-2 py-1 text-sm"
            />
            <input
              type="date"
              aria-label={tx("To")}
              value={range.to}
              onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
              className="rounded-md border border-input bg-background px-2 py-1 text-sm"
            />
          </>
        )}
        <span className="text-xs text-muted-foreground">
          {range.from} → {range.to} · {tz}
        </span>
        <span className="ms-auto flex gap-2">
          <Button variant="outline" size="sm" onClick={csv} disabled={!m} type="button">
            CSV
          </Button>
          <Button variant="outline" size="sm" onClick={xlsx} disabled={!m} type="button">
            XLSX
          </Button>
        </span>
      </div>
      {err && <p className="mt-2 text-sm text-destructive">{err}</p>}
      {m && stale && (
        <p className="mt-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-foreground">
          {tx("Warning: no events recorded for over 2 days — tracking may be disabled or blocked.")}
        </p>
      )}
      {m && cov === "partial" && (
        <p className="mt-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-foreground">
          {tx("Hourly data exists since {v}; earlier days are incomplete here.", {
            v: m.retention.hourly_since?.slice(0, 10) ?? "",
          })}
        </p>
      )}
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {cards.map(([label, n, hint]) => (
          <div key={label} className={card}>
            <div className="text-2xl font-semibold text-foreground">{n}</div>
            <div className="text-xs text-muted-foreground">{label}</div>
            {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
            {views.figures === "trend" && trend[label] && <Sparkline values={trend[label]} />}
          </div>
        ))}
      </div>
      {m &&
        (views.daily === "heatmap" ? (
          <DailyHeatmap
            days={m.series.map((s) => ({ day: s.day, total: s.views + s.searches + s.tech_views }))}
          />
        ) : (
          <Bars series={m.series} />
        ))}

      <h3 className="mt-5 text-sm font-semibold text-muted-foreground">{tx("Technology trend")}</h3>
      <select
        value={tech}
        aria-label={tx("Technology to show trend")}
        onChange={(e) => setTech(e.target.value)}
        className="mt-2 rounded-md border border-input bg-background px-2 py-1.5 text-sm"
      >
        <option value="">{tx("Choose a technology…")}</option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.name}
          </option>
        ))}
      </select>
      {techSeries && <Bars series={techSeries} />}
      {m && m.top_technologies.length > 0 && (
        <ol className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
          {m.top_technologies.slice(0, 10).map((t) => (
            <li
              key={t.item_id}
              className="flex justify-between rounded border border-border px-2 py-1"
            >
              <span>{name(t.item_id)}</span>
              <span className="text-muted-foreground">{t.views}</span>
            </li>
          ))}
        </ol>
      )}

      <p className="mt-3 text-xs text-muted-foreground">
        {tx(
          "Figures are exact totals for the chosen range in your time zone ({tz}), not a sample. Unique visitors are a daily estimate from an anonymous fingerprint that changes every day. Retention: daily totals since {v}; raw events 30 days only (since {v2}).{v3}",
          {
            tz,
            v: m?.retention.daily_since ?? "—",
            v2: m?.retention.raw_since?.slice(0, 10) ?? "—",
            v3: m?.daily_utc.estimated_days ? " Some older days are estimates." : "",
          },
        )}
      </p>
      <h3 className="mt-5 text-sm font-semibold text-muted-foreground">{tx("Latest 10 events")}</h3>
      <ul className="mt-2 divide-y divide-border rounded-md border border-border text-sm">
        {latest.length === 0 && (
          <li className="px-3 py-2 text-muted-foreground">{tx("None yet.")}</li>
        )}
        {latest.map((e) => (
          <li key={e.id} className="flex flex-wrap gap-3 px-3 py-2">
            <span className="w-40 shrink-0 text-muted-foreground">
              {formatDateTime(e.created_at)}
            </span>
            <span className="font-medium text-foreground">
              {e.kind === "search"
                ? tx("Search")
                : e.kind === "tech"
                  ? tx("Technology page")
                  : tx("Opened radar")}
            </span>
            {e.query && (
              <span className="text-foreground">
                «{e.kind === "tech" ? name(e.query) : e.query}»
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
