import { createFileRoute, useSearch } from "@tanstack/react-router";
import { HomeScreenLayout } from "@/components/home/HomeLayout";
import {
  useHomeLayout,
  useHomeBlockVisible,
  useHomeBlockProps,
  HomePreviewContext,
} from "@/components/home/home-layout-context";
import { isDefaultHomeScreen } from "@/lib/home-layout";
import { RadarChangeBanner } from "@/components/RadarChangeBanner";
import { FeatureGate } from "@/lib/feature-provider";
import { WelcomeGate } from "@/components/WelcomeGate";
import { useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { loadPublicRelations, loadStewardship } from "@/lib/relation-data";
import { publicRadarLinks, radarLinks } from "@/lib/radar-relations";
import { useFitRadarWidth } from "@/hooks/useFitRadarWidth";
import { trackRadar } from "@/lib/radar-track";
import { RadarChart } from "@/components/RadarChart";
import { RadarStage } from "@/components/radar/RadarStage";
import { useBlips } from "@/lib/radar-geometry";
import { RadarFilters, type FilterState } from "@/components/RadarFilters";
import { EMPTY_FILTERS } from "@/lib/radar-filters";
import { ItemDetail } from "@/components/ItemDetail";
import { Link } from "@tanstack/react-router";
import { teamOptions, itemUsedByTeam } from "@/lib/team-filter";
import { useRadarStore, useCategoryLabel } from "@/lib/radar-store";
import { useRadarSearch, matchesQuery } from "@/lib/radar-search";
import { useI18n } from "@/lib/i18n";
import { RING_COLOR_VAR, RING_TEXT_CLASS, type RadarItem, type RingId } from "@/lib/radar-types";
import { X, LineChart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RadarTour } from "@/components/RadarTour";

export const Route = createFileRoute("/")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: "E20E Tools - Technology Radar" },
      {
        name: "description",
        content:
          "Interactive technology radar with adopt, trial, assess and hold rings across platforms, languages, tools and data.",
      },
      { property: "og:title", content: "E20E Tools - Technology Radar" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      {
        property: "og:description",
        content: "Explore technologies by quadrant and ring, and review evaluation rationale.",
      },
    ],
  }),
  validateSearch: (s: Record<string, unknown>): { size?: number; team?: string } => {
    const n = Number(s["size"]);
    const out: { size?: number; team?: string } =
      Number.isFinite(n) && n >= 30 && n <= 200 ? { size: n } : {};
    const team = typeof s["team"] === "string" ? s["team"].slice(0, 80) : "";
    if (team) out.team = team;
    return out;
  },
  component: () => (
    <WelcomeGate>
      <RadarPage />
    </WelcomeGate>
  ),
});

type SideList = { kind: "ring"; id: RingId } | { kind: "quadrant"; id: string } | null;

export function RadarPage({ preview = false }: { preview?: boolean }) {
  const layout = useHomeLayout();
  const builderPreview = useContext(HomePreviewContext);
  const timelineVisible = useHomeBlockVisible("radar", "radar-timeline");
  const legendVisible = useHomeBlockVisible("radar", "radar-legend");
  const timelineProps = useHomeBlockProps("radar", "radar-timeline");
  const [legendTarget, setLegendTarget] = useState<HTMLDivElement | null>(null);
  const sideHeadingId = useId();
  const { items, settings, categories } = useRadarStore();
  const { t, tx } = useI18n();
  const catLabel = useCategoryLabel();
  const routeSearch = useSearch({ strict: false }) as { size?: number; team?: string };
  const search = preview ? {} : routeSearch;
  const size = search.size ?? settings.size ?? 100;
  const { query } = useRadarSearch();
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [selected, setSelected] = useState<RadarItem | null>(null);
  const [sideList, setSideList] = useState<SideList>(null);

  const filtered = useMemo(
    () =>
      items.filter((i) => {
        if (filters.quadrant !== "all" && i.quadrant !== filters.quadrant) return false;
        if (filters.ring !== "all" && i.ring !== filters.ring) return false;
        if (!matchesQuery(i, query)) return false;
        return true;
      }),
    [items, filters, query],
  );

  const handleFilters = (next: FilterState) => {
    if (next.quadrant !== filters.quadrant) {
      setSideList(next.quadrant === "all" ? null : { kind: "quadrant", id: next.quadrant });
    } else if (next.ring !== filters.ring) {
      setSideList(next.ring === "all" ? null : { kind: "ring", id: next.ring });
    }
    setFilters(next);
  };

  const sideItems = useMemo(() => {
    if (!sideList) return [];
    return sideList.kind === "ring"
      ? filtered.filter((i) => i.ring === sideList.id)
      : filtered.filter((i) => i.quadrant === sideList.id);
  }, [filtered, sideList]);

  const sideHeading = sideList
    ? sideList.kind === "ring"
      ? tx("Technologies in {name}", { name: t(`ring.${sideList.id}` as never) })
      : tx("Technologies in {name}", { name: catLabel(sideList.id) })
    : "";
  const sideColor = sideList
    ? sideList.kind === "ring"
      ? RING_COLOR_VAR[sideList.id]
      : categories.find((c) => c.id === sideList.id)?.color || "var(--color-primary)"
    : "";

  useEffect(() => {
    if (!preview) trackRadar("view");
  }, [preview]);
  useEffect(() => {
    const q = query.trim();
    if (preview || q.length < 2) return;
    // The count ignores ring/quadrant filters: zero means nothing on the radar matches the text.
    const h = setTimeout(
      () => trackRadar("search", q, items.filter((i) => matchesQuery(i, q)).length),
      1200,
    );
    return () => clearTimeout(h);
  }, [query, preview, items]);

  const blips = useBlips(filtered);
  // Everyone (guests included) reads lines from the public relationship read. Until that
  // database function is installed it returns null and role holders fall back to the
  // private relationship rows they can already read ("Used by" rule); guests get no lines.
  const { hasRole } = useAuth();
  const publicRelations = useQuery({
    queryKey: ["radar-relations-public"],
    queryFn: loadPublicRelations,
    enabled: !preview,
  });
  const publicPending = publicRelations.isSuccess && publicRelations.data === null;
  const stewardship = useQuery({
    queryKey: ["stewardship"],
    queryFn: loadStewardship,
    enabled: hasRole && !preview && publicPending,
  });
  const links = useMemo(() => {
    if (publicRelations.data) return publicRadarLinks(publicRelations.data);
    if (publicPending && hasRole && stewardship.data) return radarLinks(stewardship.data);
    return undefined;
  }, [publicRelations.data, publicPending, hasRole, stewardship.data]);
  // The radar fills the visible screen height; the admin size setting scales that fit.
  const chartRef = useRef<HTMLDivElement>(null);
  const fitWidth = useFitRadarWidth(chartRef, size / 100, !preview);
  const teams = useMemo(() => teamOptions(items), [items]);
  const team = teams.some((o) => o.slug === search.team) ? search.team : undefined;
  const dimmedIds = useMemo(
    () =>
      team ? new Set(filtered.filter((i) => !itemUsedByTeam(i, team)).map((i) => i.id)) : null,
    [filtered, team],
  );

  const detachLegend = Boolean(layout && !isDefaultBlock("radar-legend"));
  function isDefaultBlock(id: string) {
    const b = layout?.screens.radar.blocks.find((b) => b.id === id);
    return (
      !b ||
      (b.visible &&
        !b.removed &&
        !Object.keys(b.style).length &&
        !Object.keys(b.props).length &&
        b.order === (id === "radar-legend" ? 4 : 3) &&
        b.desktop.span === 12 &&
        b.tablet.span === 12 &&
        b.mobile.span === 12)
    );
  }
  const timeline = (
    <Link
      to="/timeline"
      className="absolute end-1.5 top-1.5 z-10 inline-flex items-center gap-1.5 rounded-md border border-border bg-card/80 px-2 py-0.5 text-[11px] font-medium text-muted-foreground backdrop-blur-sm hover:bg-accent hover:text-foreground"
    >
      <LineChart className="size-3" />
      {timelineProps.label || tx("Over time")}
    </Link>
  );
  const banner = (
    <FeatureGate feature="history">
      <RadarChangeBanner />
    </FeatureGate>
  );
  const filterCard = (
    <div
      data-tour="filters"
      className="rounded-xl border border-border bg-card shadow-sm p-3 sm:p-4"
    >
      <RadarFilters value={filters} onChange={handleFilters} />
    </div>
  );
  const chartCard = (
    <div
      ref={chartRef}
      data-tour="radar"
      className="relative mx-auto rounded-xl border border-border bg-card shadow-sm p-1.5 lg:col-start-1 lg:row-start-1"
      style={{
        width: fitWidth ? `${fitWidth}px` : `${55.08 * (size / 100)}rem`,
        maxWidth: "100%",
      }}
    >
      {timelineVisible && isDefaultBlock("radar-timeline") && timeline}
      <RadarStage>
        <RadarChart
          blips={blips}
          onSelect={setSelected}
          highlightId={selected?.id ?? null}
          dimmedIds={dimmedIds}
          interactiveSections
          showLegend={legendVisible}
          legendTarget={detachLegend ? legendTarget : null}
          links={links}
          onSelectRing={(ring) =>
            setSideList((cur) =>
              cur?.kind === "ring" && cur.id === ring ? null : { kind: "ring", id: ring },
            )
          }
          activeRing={sideList?.kind === "ring" ? sideList.id : (selected?.ring ?? null)}
          onSelectQuadrant={(q) =>
            setSideList((cur) =>
              cur?.kind === "quadrant" && cur.id === q ? null : { kind: "quadrant", id: q },
            )
          }
          activeQuadrant={
            sideList?.kind === "quadrant" ? sideList.id : (selected?.quadrant ?? null)
          }
        />
      </RadarStage>
    </div>
  );
  const list = sideList ? (
    <aside
      aria-labelledby={sideHeadingId}
      className="w-full min-w-0 shrink-0 rounded-xl border border-border bg-card shadow-sm p-4 lg:col-start-2 lg:row-start-1 lg:sticky lg:top-4 lg:max-h-[80vh] lg:overflow-y-auto"
    >
      <div className="flex items-center justify-between gap-2">
        <h3
          id={sideHeadingId}
          className={`flex min-w-0 items-center gap-2 text-sm font-semibold ${
            sideList.kind === "ring" ? RING_TEXT_CLASS[sideList.id] : ""
          }`}
        >
          <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: sideColor }} />
          <span className="truncate">{sideHeading}</span>
          <span className="shrink-0 text-muted-foreground">({sideItems.length})</span>
        </h3>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setSideList(null)}
          aria-label={tx("Close technology list")}
          className="min-h-11 min-w-11 shrink-0 text-muted-foreground"
        >
          <X className="size-4" />
        </Button>
      </div>
      {sideList.kind === "quadrant" && (
        <Link
          to="/sections/$sectionId"
          params={{ sectionId: sideList.id }}
          className="mt-2 inline-block text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
        >
          {tx("Open section page")}
        </Link>
      )}
      {sideItems.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {sideItems.map((item) => (
            <li key={item.id}>
              <Link
                to="/tech/$itemId"
                params={{ itemId: item.id }}
                className="block w-full rounded-lg border border-border bg-background/50 px-3 py-2 text-start transition-colors hover:border-ring hover:bg-accent"
              >
                <span className="flex items-center gap-2">
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: RING_COLOR_VAR[item.ring] }}
                  />
                  <span className="truncate text-sm font-medium">{item.name ?? ""}</span>
                </span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                  {catLabel(item.quadrant)}
                  {item.badge ? ` · ${item.badge ?? ""}` : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </aside>
  ) : null;
  if (
    layout &&
    ((builderPreview && !builderPreview.exact) || !isDefaultHomeScreen(layout, "radar"))
  )
    return (
      <>
        <HomeScreenLayout
          screen="radar"
          builtins={{
            "radar-banner": banner,
            "radar-filters": filterCard,
            "radar-chart": chartCard,
            "radar-timeline": isDefaultBlock("radar-timeline") ? null : timeline,
            "radar-legend": detachLegend ? <div ref={setLegendTarget} /> : null,
            "radar-list": list,
          }}
        />
        {filtered.length === 0 && (
          <p className="mx-auto max-w-7xl px-4 pb-4 text-center text-sm text-muted-foreground">
            {t("empty")}
          </p>
        )}
        <ItemDetail item={selected} onClose={() => setSelected(null)} />
        {!preview && !builderPreview && <RadarTour />}
      </>
    );
  return (
    <div className="px-4 py-4 sm:px-6">
      <h1 className="sr-only">{tx("Technology radar")}</h1>
      {/* Filters share the radar card's width so both edges line up. */}
      <div
        className={`mx-auto ${sideList || !fitWidth ? "max-w-7xl" : ""}`}
        style={!sideList && fitWidth ? { width: `${fitWidth}px`, maxWidth: "100%" } : undefined}
      >
        {banner}
        {filterCard}
      </div>
      <div
        className={`mt-2 flex flex-col items-center gap-2 ${
          sideList
            ? "lg:grid lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start"
            : "lg:justify-center"
        }`}
      >
        {chartCard}
        {list}
      </div>

      <p role="status" aria-atomic="true" className="sr-only">
        {sideList ? `${sideHeading} (${sideItems.length})` : ""}
      </p>

      {filtered.length === 0 && (
        <p className="mt-4 text-center text-sm text-muted-foreground">{t("empty")}</p>
      )}

      <ItemDetail item={selected} onClose={() => setSelected(null)} />
      {!preview && !builderPreview && <RadarTour />}
    </div>
  );
}
