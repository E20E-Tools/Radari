import { guardFeatureRoute } from "@/lib/feature-provider";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRadarStore } from "@/lib/radar-store";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { RINGS, RING_COLOR_VAR } from "@/lib/radar-types";
import {
  normalizeRelations,
  RELATION_INFO,
  RELATION_TYPES,
  type Relation,
  type RelationType,
} from "@/lib/relations";
import { loadStewardship, relationClient } from "@/lib/relation-data";
import { Button } from "@/components/ui/button";
import { Focus, List, Network, Plus, X } from "lucide-react";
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
import { layoutGroupedMap, type MapEdge } from "@/lib/dependency-map";
import { GroupedMap } from "@/components/dependencies/GroupedMap";
import { FocusView } from "@/components/dependencies/FocusView";
import { RelationDialog, type NewRelation } from "@/components/dependencies/RelationDialog";
export const Route = createFileRoute("/_authenticated/dependencies")({
  staticData: { sitemap: false, feature: "dependencies" },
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
type Mode = "map" | "focus" | "list";

function Dependencies() {
  const { items, categories } = useRadarStore();
  const { hasRole, canEdit } = useAuth();
  const { t, tx, tl } = useI18n();
  const relLabel = (type: RelationType) => tl(RELATION_INFO[type].word);
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["stewardship"], queryFn: loadStewardship, enabled: hasRole });
  const [filter, setFilter] = useState<FacetFilter>(EMPTY_FILTER);
  const [mode, setMode] = useState<Mode>("map");
  const [type, setType] = useState("");
  const [selected, setSelected] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<{ source: string; target: string } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setNarrow(entry.contentRect.width < 640);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const edges: MapEdge[] = useMemo(
    () =>
      (query.data ?? []).flatMap((s) =>
        normalizeRelations(s.dependencies, s.relations).map((r) => ({ ...r, source: s.item_id })),
      ),
    [query.data],
  );
  const visibleEdges = useMemo(() => edges.filter((e) => !type || e.type === type), [edges, type]);
  const shownItems = useMemo(
    () =>
      items.filter((i) =>
        matchesFacets({ text: [i.name], quadrant: i.quadrant, ring: i.ring }, filter),
      ),
    [items, filter],
  );
  const layout = useMemo(
    () =>
      layoutGroupedMap(
        shownItems,
        categories.map((c) => ({ id: c.id, label: c.name })),
        narrow ? 1 : 2,
      ),
    [shownItems, categories, narrow],
  );
  const shownIds = new Set(shownItems.map((i) => i.id));
  const displayedEdges = visibleEdges.filter(
    (e) => shownIds.has(e.source) && shownIds.has(e.target),
  );
  useEffect(() => {
    if (selected && !items.some((n) => n.id === selected)) setSelected("");
  }, [items, selected]);

  const nameOf = (id: string) => {
    const it = items.find((i) => i.id === id);
    return (it?.name ?? "") || id;
  };
  const rowOf = (id: string) => query.data?.find((s) => s.item_id === id);
  /** Saves the full relation list stored on one technology (the edge's source). */
  const saveFor = async (itemId: string, next: Relation[], why: string) => {
    if (!canEdit || busy || query.isPending || query.isError) return false;
    const row = rowOf(itemId);
    setBusy(true);
    setError("");
    try {
      const { error } = await relationClient.rpc("stewardship_upsert", {
        _item: itemId,
        _p: { ...row, relations: next },
        _expected_revision: row?.revision ?? 0,
        _reason: why,
      });
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ["stewardship"] });
      setReason("");
      return true;
    } catch (e) {
      setError(e instanceof Error ? tl(e.message) : String(e));
      await qc.invalidateQueries({ queryKey: ["stewardship"] });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const addRelation = async (r: NewRelation) => {
    const row = rowOf(r.source);
    const current = normalizeRelations(row?.dependencies, row?.relations);
    const ok = await saveFor(
      r.source,
      [...current, { target: r.target, type: r.type, note: r.note }],
      r.reason,
    );
    if (ok) {
      setDialog(null);
      setSelected(r.source);
    }
  };
  const removeEdge = (e: MapEdge) => {
    const row = rowOf(e.source);
    const current = normalizeRelations(row?.dependencies, row?.relations);
    void saveFor(
      e.source,
      current.filter((r) => !(r.target === e.target && r.type === e.type)),
      reason.trim(),
    );
  };
  const open = (id: string) => {
    setSelected(id);
    setMode("focus");
  };
  const selItem = items.find((i) => i.id === selected);
  const linked = displayedEdges.filter((e) => e.source === selected || e.target === selected);

  return (
    <AnalyzePage
      path="/dependencies"
      title={tx("Dependencies")}
      description={tx(
        "How technologies depend on, build on, replace and work with each other. Select a technology to focus on it.",
      )}
      kpis={
        <>
          <Kpi label={tx("Technologies shown")} value={shownItems.length} />
          <Kpi label={tx("Relationships")} value={displayedEdges.length} />
          <Kpi
            label={tx("Dependency links")}
            value={displayedEdges.filter((e) => RELATION_INFO[e.type].chain).length}
          />
          <Kpi
            label={tx("Not linked yet")}
            value={
              shownItems.filter(
                (i) => !displayedEdges.some((e) => e.source === i.id || e.target === i.id),
              ).length
            }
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
                  ["focus", "Focus", Focus],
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
                  {tl(text)}
                </button>
              ))}
            </div>
            {canEdit && (
              <Button
                type="button"
                onClick={() => setDialog({ source: selected, target: "" })}
                disabled={query.isPending || query.isError}
              >
                <Plus className="size-4" aria-hidden="true" />
                {tx("Add relationship")}
              </Button>
            )}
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
        <div ref={wrap} className="min-w-0 space-y-2">
          {mode === "map" && (
            <GroupedMap
              layout={layout}
              edges={displayedEdges}
              selected={selected}
              canLink={canEdit && !query.isError && !query.isPending}
              onOpen={open}
              onLink={(source, target) => setDialog({ source, target })}
            />
          )}
          {mode === "focus" &&
            (selItem ? (
              <FocusView
                item={selItem}
                edges={visibleEdges}
                nameOf={nameOf}
                onFocus={setSelected}
                onBack={() => setMode("map")}
              />
            ) : (
              <EmptyState
                icon={Focus}
                title={tx("Choose a technology to focus on")}
                body={tx("Select a card on the map or a name in the list.")}
              />
            ))}
          {mode === "list" && (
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
                        onClick={() => open(e.source)}
                      >
                        {nameOf(e.source)}
                      </button>
                      <span
                        className="rounded-full border px-2 py-0.5 text-xs text-foreground"
                        style={{ borderColor: RELATION_INFO[e.type].color }}
                      >
                        {relLabel(e.type)}
                      </span>
                      <button
                        type="button"
                        className="font-medium text-primary hover:underline"
                        onClick={() => open(e.target)}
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
                    stroke={RELATION_INFO[r].color}
                    strokeWidth="2.5"
                    strokeDasharray={RELATION_INFO[r].dash}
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
          </div>
          {mode === "map" && (
            <p className="text-xs text-muted-foreground">
              {canEdit
                ? tx(
                    "Hover a card to light up its links · select it to focus · drag from its dot to another card to link them · scroll to zoom",
                  )
                : tx("Hover a card to light up its links · select it to focus · scroll to zoom")}
            </p>
          )}
          <p role="status" className="sr-only">
            {tx("{n} technologies · {m} relationships", {
              n: shownItems.length,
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
        </div>
        <aside className="space-y-3 self-start lg:sticky lg:top-24">
          {!selItem && (
            <EmptyState
              icon={Network}
              title={tx("Select a technology")}
              body={tx("Choose a card on the map or a name in the list to see its relationships.")}
            />
          )}
          {selItem && (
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
              <RingPill ring={selItem.ring} />
              <div className="flex flex-wrap gap-2">
                <Button asChild variant="outline" size="sm">
                  <Link to="/tech/$itemId" params={{ itemId: selected }}>
                    {tx("Open technology")}
                  </Link>
                </Button>
                {canEdit && (
                  <Button
                    size="sm"
                    onClick={() => setDialog({ source: selected, target: "" })}
                    disabled={query.isPending || query.isError}
                  >
                    <Plus className="size-4" aria-hidden="true" />
                    {tx("Link to…")}
                  </Button>
                )}
              </div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {tx("Relationships")} ({linked.length})
              </h3>
              {!linked.length && (
                <p className="text-sm text-muted-foreground">{tx("No relationships yet.")}</p>
              )}
              <ul className="space-y-1">
                {linked.map((e) => {
                  const out = e.source === selected;
                  return (
                    <li
                      key={`${e.source}:${e.target}:${e.type}`}
                      className="flex items-center justify-between gap-2 border-s-4 ps-2 text-sm"
                      style={{ borderColor: RELATION_INFO[e.type].color }}
                    >
                      <span className="min-w-0 break-words">
                        <span className="text-muted-foreground">
                          {tl(out ? RELATION_INFO[e.type].word : RELATION_INFO[e.type].inverse)}
                        </span>{" "}
                        <button
                          type="button"
                          className="font-medium text-primary hover:underline"
                          onClick={() => setSelected(out ? e.target : e.source)}
                        >
                          {nameOf(out ? e.target : e.source)}
                        </button>
                        {e.note && (
                          <span className="block text-xs text-muted-foreground">{e.note}</span>
                        )}
                      </span>
                      {canEdit && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy || query.isError}
                          onClick={() => removeEdge(e)}
                          aria-label={tx("Remove {rel} {name}", {
                            rel: tl(RELATION_INFO[e.type].word),
                            name: nameOf(out ? e.target : e.source),
                          })}
                        >
                          {tx("Remove")}
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {canEdit && linked.length > 0 && (
                <input
                  className={`${control} w-full text-sm`}
                  aria-label={tx("Reason for removing (optional)")}
                  placeholder={tx("Reason for removing (optional)")}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              )}
              {error && !dialog && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
            </section>
          )}
        </aside>
      </div>
      {canEdit && (
        <RelationDialog
          open={!!dialog}
          onOpenChange={(o) => {
            if (!o) {
              setDialog(null);
              setError("");
            }
          }}
          items={items}
          edges={edges}
          initialSource={dialog?.source ?? ""}
          initialTarget={dialog?.target ?? ""}
          busy={busy}
          error={dialog ? error : ""}
          onSave={(r) => void addRelation(r)}
        />
      )}
    </AnalyzePage>
  );
}
