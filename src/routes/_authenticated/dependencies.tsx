import { guardFeatureRoute } from "@/lib/feature-provider";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRadarStore } from "@/lib/radar-store";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { RINGS, RING_COLOR_VAR } from "@/lib/radar-types";
import {
  normalizeRelations,
  RELATION_TYPES,
  type Relation,
  type RelationType,
} from "@/lib/relations";
import { loadStewardship, relationClient } from "@/lib/relation-data";
import { Button } from "@/components/ui/button";
import { select } from "d3-selection";
import { zoom, zoomIdentity, type ZoomBehavior } from "d3-zoom";
import { List, Minus, Network, Plus, RotateCcw, X } from "lucide-react";
import { EMPTY_FILTER, matchesFacets, type FacetFilter } from "@/lib/analyze";
import {
  AnalyzeCard,
  AnalyzePage,
  AnalyzeSkeleton,
  EmptyState,
  ErrorState,
  FilterToolbar,
  Kpi,
  RingPill,
} from "@/components/analyze/AnalyzePage";
import {
  DEPENDENCY_CENTER,
  dependencyEdgeLayout,
  dependencyOrbitRadius,
  fitDependencyMap,
  layoutDependencyMap,
  nodeLabelAnchor,
} from "@/lib/dependency-map";
export const Route = createFileRoute("/_authenticated/dependencies")({
  staticData: { sitemap: false },
  beforeLoad: () => guardFeatureRoute("dependencies"),
  head: () => ({
    meta: [
      { title: "Dependency map — Tech Radar" },
      { name: "description", content: "Explore typed technology dependencies and integrations." },
      { property: "og:title", content: "Dependency map — Tech Radar" },
      { property: "og:description", content: "Interactive technology relationship network." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dependencies,
});
const control = "rounded-md border border-input bg-background p-2 text-foreground";
function Dependencies() {
  const { items, categories } = useRadarStore();
  const { hasRole, canEdit } = useAuth();
  const { t, tx, tl } = useI18n();
  const relLabel = (type: RelationType) => tx(RELATION_WORD[type]);
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["stewardship"], queryFn: loadStewardship, enabled: hasRole });
  const [filter, setFilter] = useState<FacetFilter>(EMPTY_FILTER);
  const [mode, setMode] = useState<"map" | "list">("map");
  const [type, setType] = useState("");
  const [selected, setSelected] = useState("");
  const [target, setTarget] = useState("");
  const [newType, setNewType] = useState<RelationType>("depends_on");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const svg = useRef<SVGSVGElement>(null);
  const [surfaceWidth, setSurfaceWidth] = useState(900);
  const surfaceHeight = surfaceWidth < 600 ? 1100 : 720;
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSurfaceWidth(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [mode]);
  const zoomBehavior = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const arrowId = useId().replaceAll(":", "");
  const edges = useMemo(
    () =>
      (query.data ?? []).flatMap((s) =>
        normalizeRelations(s.dependencies, s.relations).map((r) => ({ ...r, source: s.item_id })),
      ),
    [query.data],
  );
  const visibleEdges = useMemo(() => edges.filter((e) => !type || e.type === type), [edges, type]);
  const nodes = useMemo(
    () =>
      layoutDependencyMap(
        items.filter((i) =>
          matchesFacets({ text: [i.name], quadrant: i.quadrant, ring: i.ring }, filter),
        ),
        visibleEdges,
      ),
    [items, filter, visibleEdges],
  );
  const map = new Map(nodes.map((n) => [n.id, n]));
  const displayedEdges = visibleEdges.filter((e) => map.has(e.source) && map.has(e.target));
  const fittedView = useMemo(() => fitDependencyMap(nodes, surfaceHeight), [nodes, surfaceHeight]);
  const labelSize = Math.max(12, 11 / ((Math.max(0.01, view.k) * surfaceWidth) / 900));
  const renderedEdges = dependencyEdgeLayout(nodes, displayedEdges, labelSize);
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const behavior = zoom<SVGSVGElement, unknown>()
      .extent([
        [0, 0],
        [900, surfaceHeight],
      ])
      .scaleExtent([0.2, 5])
      .clickDistance(5)
      .filter(
        (event) =>
          event.type === "wheel" || (!event.button && !event.target.closest('[role="button"]')),
      )
      .on("zoom", (event) =>
        setView({ x: event.transform.x, y: event.transform.y, k: event.transform.k }),
      );
    zoomBehavior.current = behavior;
    const surface = select(el);
    surface.call(behavior).on("dblclick.zoom", null);
    surface.call(
      behavior.transform,
      zoomIdentity.translate(fittedView.x, fittedView.y).scale(fittedView.k),
    );
    return () => {
      surface.on(".zoom", null);
      zoomBehavior.current = null;
    };
  }, [fittedView, surfaceHeight, mode]);
  useEffect(() => {
    if (selected && !nodes.some((n) => n.id === selected)) setSelected("");
  }, [nodes, selected]);
  const resetView = () => {
    if (svg.current && zoomBehavior.current)
      select(svg.current).call(
        zoomBehavior.current.transform,
        zoomIdentity.translate(fittedView.x, fittedView.y).scale(fittedView.k),
      );
  };
  const changeZoom = (factor: number) => {
    if (svg.current && zoomBehavior.current)
      select(svg.current).call(zoomBehavior.current.scaleBy, factor, [450, surfaceHeight / 2]);
  };
  const row = query.data?.find((s) => s.item_id === selected);
  const relations = normalizeRelations(row?.dependencies, row?.relations);
  const save = async (next: Relation[]) => {
    if (!canEdit || busy || query.isPending || query.isError) return;
    setBusy(true);
    setError("");
    try {
      const { error } = await relationClient.rpc("stewardship_upsert", {
        _item: selected,
        _p: { ...row, relations: next },
        _expected_revision: row?.revision ?? 0,
        _reason: reason.trim(),
      });
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ["stewardship"] });
      setReason("");
    } catch (e) {
      setError(e instanceof Error ? tl(e.message) : String(e));
      await qc.invalidateQueries({ queryKey: ["stewardship"] });
    } finally {
      setBusy(false);
    }
  };
  const nameOf = (id: string) => {
    const it = items.find((i) => i.id === id);
    return (it?.name ?? "") || id;
  };
  const incoming = edges.filter((e) => e.target === selected);
  return (
    <AnalyzePage
      path="/dependencies"
      title={tx("Dependencies")}
      description={tx("How technologies depend on, replace and integrate with each other.")}
      kpis={
        <>
          <Kpi label={tx("Technologies shown")} value={nodes.length} />
          <Kpi label={tx("Relationships")} value={displayedEdges.length} />
          <Kpi
            label={tx("Depends on")}
            value={displayedEdges.filter((e) => e.type === "depends_on").length}
          />
          <Kpi
            label={tx("Replaces")}
            value={displayedEdges.filter((e) => e.type === "replaces").length}
          />
        </>
      }
    >
      <FilterToolbar
        value={filter}
        onChange={setFilter}
        quadrants={categories.map((c) => c.id)}
        placeholder={tx("Search technologies")}
        extra={
          <>
            <select
              aria-label={tx("Relation type")}
              className={`${control} h-10 max-w-full min-w-0`}
              value={type}
              onChange={(e) => setType(e.target.value)}
            >
              <option value="">{tx("All relation types")}</option>
              {RELATION_TYPES.map((r) => (
                <option key={r} value={r}>
                  {relLabel(r)}
                </option>
              ))}
            </select>
            <div
              role="radiogroup"
              aria-label={tx("View")}
              className="flex rounded-lg border border-border p-0.5"
            >
              {(
                [
                  ["map", "Map", Network],
                  ["list", "List", List],
                ] as const
              ).map(([id, text, Icon]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={mode === id}
                  onClick={() => setMode(id)}
                  className={`inline-flex min-h-9 items-center gap-1 rounded-md px-3 text-sm ${mode === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                >
                  <Icon className="size-4" aria-hidden="true" />
                  {tx(text)}
                </button>
              ))}
            </div>
          </>
        }
      />
      {query.isPending && <AnalyzeSkeleton label={tx("Loading relationships")} />}
      {query.isError && (
        <ErrorState
          message={tx("We couldn't load the relationships. Check your connection and try again.")}
          onRetry={() => void query.refetch()}
        />
      )}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-2">
          {mode === "map" ? (
            <div className="relative">
              <div className="absolute end-2 top-2 z-10 flex gap-1">
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => changeZoom(1.25)}
                  aria-label={tx("Zoom in")}
                  title={tx("Zoom in")}
                >
                  <Plus />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => changeZoom(0.8)}
                  aria-label={tx("Zoom out")}
                  title={tx("Zoom out")}
                >
                  <Minus />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  onClick={resetView}
                  aria-label={tx("Reset view")}
                  title={tx("Reset view")}
                >
                  <RotateCcw className="size-4" />
                </Button>
              </div>
              <svg
                ref={svg}
                viewBox={`0 0 900 ${surfaceHeight}`}
                role="group"
                aria-label={tx("Technology dependency network")}
                className="w-full touch-none rounded-lg border border-border bg-card"
              >
                <defs>
                  {RINGS.map((ring) => (
                    <marker
                      key={ring}
                      id={`${arrowId}-${ring}`}
                      viewBox="0 0 10 10"
                      refX="10"
                      refY="5"
                      markerWidth="6"
                      markerHeight="6"
                      orient="auto"
                    >
                      <path d="M 0 0 L 10 5 L 0 10 z" fill={RING_COLOR_VAR[ring]} />
                    </marker>
                  ))}
                </defs>
                <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
                  <circle
                    cx={DEPENDENCY_CENTER.x}
                    cy={DEPENDENCY_CENTER.y}
                    r={dependencyOrbitRadius(nodes.length)}
                    fill="none"
                    stroke="var(--border)"
                    strokeWidth="1"
                    aria-hidden="true"
                    pointerEvents="none"
                  />
                  {renderedEdges.map((e) => {
                    const sourceRing = map.get(e.source)?.ring ?? "adopt";
                    const active = selected === e.source || selected === e.target;
                    return (
                      <g key={`${e.source}:${e.target}:${e.type}`}>
                        <path
                          key={`${e.source}:${e.target}:${e.type}`}
                          d={e.path}
                          fill="none"
                          stroke={RING_COLOR_VAR[sourceRing]}
                          strokeWidth={active ? 2.5 : 1.2}
                          strokeOpacity={!selected || active ? 0.55 : 0.08}
                          strokeDasharray={
                            e.type === "replaces"
                              ? "6 3"
                              : e.type === "integrates_with"
                                ? "2 3"
                                : undefined
                          }
                          markerEnd={`url(#${arrowId}-${sourceRing})`}
                        >
                          <title>
                            {relLabel(e.type)}: {e.note}
                          </title>
                        </path>
                        {(selected
                          ? selected === e.source || selected === e.target
                          : view.k >= 1.4) && (
                          <text
                            x={e.label.x}
                            y={e.label.y}
                            textAnchor="middle"
                            fontSize={labelSize}
                            fill="var(--foreground)"
                            stroke="var(--card)"
                            strokeWidth="4"
                            paintOrder="stroke"
                            strokeLinejoin="round"
                          >
                            {relLabel(e.type)}
                          </text>
                        )}
                      </g>
                    );
                  })}
                  {nodes.map((n) => (
                    <g
                      key={n.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`${n.name ?? ""} · ${t(`ring.${n.ring}` as never)}`}
                      aria-pressed={selected === n.id}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => setSelected(n.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelected(n.id);
                        }
                      }}
                      className="cursor-pointer"
                    >
                      <title>{n.name ?? ""}</title>
                      <circle
                        cx={n.x}
                        cy={n.y}
                        r={selected === n.id ? 11 : 7}
                        fill={RING_COLOR_VAR[n.ring]}
                        stroke={selected === n.id ? "var(--foreground)" : "var(--background)"}
                        strokeWidth="2"
                      />
                      <text
                        x={nodeLabelAnchor(n, labelSize).x}
                        y={nodeLabelAnchor(n, labelSize).y}
                        textAnchor={nodeLabelAnchor(n, labelSize).anchor}
                        fill="var(--foreground)"
                        fontSize={labelSize}
                        stroke="var(--card)"
                        strokeWidth="4"
                        paintOrder="stroke"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        {n.name ?? ""}
                      </text>
                    </g>
                  ))}
                </g>
              </svg>
            </div>
          ) : (
            <AnalyzeCard title={tx("Relationships")}>
              {displayedEdges.length ? (
                <ul className="divide-y divide-border text-sm">
                  {displayedEdges.map((e) => (
                    <li
                      key={`${e.source}:${e.target}:${e.type}`}
                      className="flex flex-wrap items-center gap-2 py-2"
                    >
                      <button
                        type="button"
                        className="font-medium text-primary hover:underline"
                        onClick={() => setSelected(e.source)}
                      >
                        {nameOf(e.source)}
                      </button>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-foreground">
                        {relLabel(e.type)}
                      </span>
                      <button
                        type="button"
                        className="font-medium text-primary hover:underline"
                        onClick={() => setSelected(e.target)}
                      >
                        {nameOf(e.target)}
                      </button>
                      {e.note && <span className="text-xs text-muted-foreground">{e.note}</span>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">{tx("No relationships to list.")}</p>
              )}
            </AnalyzeCard>
          )}
          <div
            className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground"
            aria-label={tx("Legend")}
          >
            {RELATION_TYPES.map((r) => (
              <span key={r} className="inline-flex items-center gap-1.5">
                <svg width="28" height="8" aria-hidden="true">
                  <line
                    x1="0"
                    y1="4"
                    x2="28"
                    y2="4"
                    stroke="var(--muted-foreground)"
                    strokeWidth="2"
                    strokeDasharray={
                      r === "replaces" ? "6 3" : r === "integrates_with" ? "2 3" : undefined
                    }
                  />
                </svg>
                {relLabel(r)}
              </span>
            ))}
            {RINGS.map((r) => (
              <span key={r} className="inline-flex items-center gap-1">
                <span className="size-2.5 rounded-full" style={{ background: RING_COLOR_VAR[r] }} />
                {t(`ring.${r}` as never)}
              </span>
            ))}
            <span>{tx("Scroll or pinch to zoom · drag to pan · select a node to inspect")}</span>
          </div>
          <p role="status" className="sr-only">
            {tx("{n} technologies · {m} relationships", {
              n: nodes.length,
              m: displayedEdges.length,
            })}
          </p>
          {!query.isPending && !query.isError && !displayedEdges.length && (
            <p className="text-sm text-muted-foreground">
              {tx(
                "No saved relationships match these filters. Try clearing filters or choosing another relation type.",
              )}
            </p>
          )}
          {!nodes.length && (
            <p className="text-sm text-muted-foreground">{tx("No matching technologies.")}</p>
          )}
        </div>
        <aside className="space-y-3 self-start lg:sticky lg:top-24">
          {!selected && (
            <EmptyState
              icon={Network}
              title={tx("Select a technology")}
              body={tx("Choose a node on the map or a name in the list to see its relationships.")}
            />
          )}
          {selected && (
            <section className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-semibold text-foreground">{nameOf(selected)}</h2>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={tx("Close")}
                  onClick={() => setSelected("")}
                >
                  <X className="size-4" />
                </Button>
              </div>
              {(() => {
                const it = items.find((i) => i.id === selected);
                return it ? <RingPill ring={it.ring} /> : null;
              })()}
              <Button asChild variant="outline" size="sm">
                <Link to="/tech/$itemId" params={{ itemId: selected }}>
                  {tx("Open technology")}
                </Link>
              </Button>
              {incoming.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {tx("Used by")}
                  </h3>
                  <ul className="mt-1 text-sm">
                    {incoming.map((e) => (
                      <li key={`${e.source}:${e.type}`}>
                        <button
                          type="button"
                          className="text-primary hover:underline"
                          onClick={() => setSelected(e.source)}
                        >
                          {nameOf(e.source)}
                        </button>{" "}
                        <span className="text-xs text-muted-foreground">· {relLabel(e.type)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {tx("Outgoing")}
              </h3>
              {!relations.length && (
                <p className="text-sm text-muted-foreground">{tx("No outgoing relationships.")}</p>
              )}
              <ul>
                {relations.map((r, i) => (
                  <li
                    key={`${r.target}:${r.type}`}
                    className="flex flex-wrap items-center gap-3 break-words py-1"
                  >
                    {nameOf(r.target)} · {relLabel(r.type)} · {r.note}
                    {canEdit && (
                      <Button
                        variant="outline"
                        disabled={busy || reason.trim().length < 5 || query.isError}
                        onClick={() => void save(relations.filter((_, j) => i !== j))}
                      >
                        {tx("Remove")}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              {canEdit && (
                <div className="grid gap-2">
                  <select
                    aria-label={tx("Target technology")}
                    className={`${control} max-w-full min-w-0`}
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                  >
                    <option value="">{tx("Select target")}</option>
                    {items
                      .filter((i) => i.id !== selected)
                      .map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.name ?? ""}
                        </option>
                      ))}
                  </select>
                  <select
                    className={`${control} max-w-full min-w-0`}
                    aria-label={tx("New relation type")}
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as RelationType)}
                  >
                    {RELATION_TYPES.map((r) => (
                      <option key={r} value={r}>
                        {relLabel(r)}
                      </option>
                    ))}
                  </select>
                  <input
                    className={`${control} max-w-full min-w-0`}
                    aria-label={tx("Note")}
                    placeholder={tx("Note (280 characters)")}
                    maxLength={280}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                  <input
                    className={`${control} max-w-full min-w-0`}
                    aria-label={tx("Reason")}
                    placeholder={tx("Reason (required for add/remove)")}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                  <Button
                    disabled={
                      busy ||
                      query.isError ||
                      !target ||
                      reason.trim().length < 5 ||
                      relations.length >= 50 ||
                      relations.some((r) => r.target === target && r.type === newType)
                    }
                    onClick={() => void save([...relations, { target, type: newType, note }])}
                  >
                    {tx("Add relation")}
                  </Button>
                </div>
              )}
              {error && (
                <p role="alert" className="text-destructive">
                  {error}
                </p>
              )}
            </section>
          )}
        </aside>
      </div>
    </AnalyzePage>
  );
}
const RELATION_WORD = {
  depends_on: "depends on",
  replaces: "replaces",
  integrates_with: "integrates with",
} as const satisfies Record<RelationType, string>;
