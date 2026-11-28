import { riyadhDate } from "@/lib/evaluation-reminder";
import { HISTORY_LIMIT } from "@/lib/item-field-rules";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ExternalLink, Pencil, Plus, Search, SearchX, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { SettingsCard } from "../settings-ui";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ConfirmDialog, useConfirmDialog } from "@/components/ConfirmDialog";
import { ItemEditModal } from "@/components/ItemEditModal";
import { PositioningSection } from "@/components/AdminSections";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { applyDefaults } from "@/lib/item-defaults";
import { useCategoryLabel, useRadarStore } from "@/lib/radar-store";
import { RINGS, type RadarItem, type RingId } from "@/lib/radar-types";
import {
  INDICATOR_KINDS,
  computeIndicators,
  indicatorKinds,
  type IndicatorKind,
} from "@/lib/radar-indicators";
import { EmptyState, FilterChip, StatusBadge, type Tone } from "@/components/ui/admin-display";
import type { SectionProps } from "../section-props";

/** Row indicator tone: blocked or overdue first, then due soon or pending, licence as info. */
const INDICATOR_TONE: Partial<Record<IndicatorKind, Tone>> = {
  "review-overdue": "danger",
  "security-blocked": "danger",
  "review-soon": "warning",
  "security-pending": "warning",
  "licence-review": "info",
};

const field =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-ring";

/** Allocated once when the create form opens and kept across retries (no duplicate creates). */
const newTechnologyId = () =>
  `tech-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const emptyItem = (): RadarItem => ({
  id: "",
  name: "",
  quadrant: "platforms",
  ring: "assess",
  status: "new",
  tags: [],
  description: "",
  rationale: "",
  history: [],
});

const isKind = (v: string | undefined): v is IndicatorKind =>
  !!v && INDICATOR_KINDS.some((k) => k.kind === v);

export default function TechnologiesSection({ tab, onTab, params }: SectionProps) {
  const { tx } = useI18n();
  return (
    <Tabs value={tab ?? "list"} onValueChange={onTab}>
      <TabsList aria-label={tx("Technologies views")} className="print:hidden">
        <TabsTrigger value="list">{tx("List")}</TabsTrigger>
        <TabsTrigger value="position">{tx("Position on radar")}</TabsTrigger>
      </TabsList>
      <TabsContent value="list" className="mt-4">
        <TechnologyList
          initialIndicator={isKind(params.ind) ? params.ind : ""}
          initialName={params.add ?? ""}
        />
      </TabsContent>
      <TabsContent value="position" className="mt-4">
        <PositioningSection />
      </TabsContent>
    </Tabs>
  );
}

function TechnologyList({
  initialIndicator,
  initialName,
}: {
  initialIndicator: IndicatorKind | "";
  /** From the unmet-search report: opens the existing add flow with this name (editors only). */
  initialName: string;
}) {
  const { confirm, confirmationDialog } = useConfirmDialog();
  const { t, tx, tl } = useI18n();
  const { items, upsert, remove, categories, settings } = useRadarStore();
  const catLabel = useCategoryLabel();
  const { canEdit } = useAuth();

  const [q, setQ] = useState("");
  const [quadrant, setQuadrant] = useState("");
  const [ring, setRing] = useState<RingId | "">("");
  const [indicator, setIndicator] = useState<IndicatorKind | "">(initialIndicator);

  const [draft, setDraft] = useState<RadarItem | null>(null);
  const [isNew, setIsNew] = useState(false);
  const prefilled = useRef(false);
  useEffect(() => {
    const name = initialName.trim().slice(0, 120);
    if (!name || !canEdit || prefilled.current) return;
    prefilled.current = true;
    setDraft({
      ...applyDefaults(emptyItem(), settings.itemDefaults),
      id: newTechnologyId(),
      name,
    });
    setIsNew(true);
  }, [initialName, canEdit, settings.itemDefaults]);

  const [selected, setSelected] = useState<string[]>([]);
  const [bulkKind, setBulkKind] = useState<"ring" | "quadrant">("ring");
  const [bulkTarget, setBulkTarget] = useState("");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkReason, setBulkReason] = useState("");
  const [progress, setProgress] = useState<number | null>(null);

  const rows = useMemo(() => {
    const today = new Date();
    const needle = q.trim().toLowerCase();
    return items
      .map((item) => ({ item, kinds: indicatorKinds(computeIndicators(item, today)) }))
      .filter(
        ({ item, kinds }) =>
          (!needle || [item.name, ...(item.tags ?? [])].join(" ").toLowerCase().includes(needle)) &&
          (!quadrant || item.quadrant === quadrant) &&
          (!ring || item.ring === ring) &&
          (!indicator || kinds.includes(indicator)),
      )
      .sort((a, b) => a.item.name.localeCompare(b.item.name));
  }, [items, q, quadrant, ring, indicator]);
  const visibleIds = rows.map((r) => r.item.id);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selected.includes(id));
  const filtered = !!(q || quadrant || ring || indicator);
  const clearFilters = () => {
    setQ("");
    setQuadrant("");
    setRing("");
    setIndicator("");
  };
  const startAdd = () => {
    setDraft({ ...applyDefaults(emptyItem(), settings.itemDefaults), id: newTechnologyId() });
    setIsNew(true);
  };

  // Sequential upserts with one shared reason; each write keeps its own server checks.
  const bulkMove = async () => {
    if (!canEdit || !bulkTarget || (bulkKind === "ring" && !bulkReason.trim())) return;
    const batch = items.filter((item) => selected.includes(item.id));
    const failed: string[] = [];
    setProgress(0);
    try {
      for (const [index, item] of batch.entries()) {
        setProgress(index + 1);
        const nextRing = bulkKind === "ring" ? (bulkTarget as RadarItem["ring"]) : item.ring;
        const nextQuadrant = bulkKind === "quadrant" ? bulkTarget : item.quadrant;
        const reason = bulkReason.trim();
        const moved = nextRing !== item.ring;
        try {
          const ok = await upsert(
            {
              ...item,
              ring: nextRing,
              quadrant: nextQuadrant,
              pos: nextRing === item.ring && nextQuadrant === item.quadrant ? item.pos : undefined,
              history: moved
                ? [
                    ...(item.history ?? []),
                    {
                      date: riyadhDate(new Date()),
                      ring: nextRing,
                      note: reason,
                    },
                  ].slice(-HISTORY_LIMIT)
                : item.history,
            },
            { reason, source: "manage" },
          );
          if (!ok) failed.push(item.name);
        } catch {
          failed.push(item.name);
        }
      }
      toast(
        tx("{v} moved · {length} failed", {
          v: batch.length - failed.length,
          length: failed.length,
        }),
        {
          description: failed.join(", "),
        },
      );
    } finally {
      setProgress(null);
      setSelected([]);
      setBulkReason("");
    }
  };

  return (
    <SettingsCard
      layout="stack"
      title={tx("All technologies")}
      description={tx(
        "Search, filter, edit and move technologies. Every change keeps its own history and checks.",
      )}
    >
      {confirmationDialog}
      <ConfirmDialog
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        destructive={false}
        title={tx("Bulk move")}
        description={tx("{length} selected → {bulkTarget}", {
          length: selected.length,
          bulkTarget,
        })}
        confirmLabel={tx("Move")}
        cancelLabel={tx("Cancel")}
        disabled={!canEdit || (bulkKind === "ring" && !bulkReason.trim())}
        onConfirm={bulkMove}
      >
        <label className="text-sm">
          {tx("Reason for bulk move")}
          <textarea
            className={`${field} mt-1`}
            maxLength={300}
            required={bulkKind === "ring"}
            value={bulkReason}
            onChange={(e) => setBulkReason(e.target.value)}
          />
        </label>
      </ConfirmDialog>

      <div
        role="toolbar"
        aria-label={tx("Technology filters")}
        data-settings-toolbar=""
        className="flex flex-wrap items-end gap-3"
      >
        <label className="min-w-48 flex-1 text-xs font-medium text-muted-foreground">
          {tx("Search")}
          <span className="relative mt-1 block">
            <Search className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              className={`${field} ps-8`}
              placeholder={tx("Name or tag")}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </span>
        </label>
        <label className="text-xs font-medium text-muted-foreground">
          {tx("Quadrant")}
          <select
            className={`${field} mt-1`}
            value={quadrant}
            onChange={(e) => setQuadrant(e.target.value)}
          >
            <option value="">{tx("All")}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {tl(catLabel(c.id))}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium text-muted-foreground">
          {tx("Ring")}
          <select
            className={`${field} mt-1`}
            value={ring}
            onChange={(e) => setRing(e.target.value as RingId | "")}
          >
            <option value="">{tx("All")}</option>
            {RINGS.map((r) => (
              <option key={r} value={r}>
                {t(`ring.${r}` as never)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium text-muted-foreground">
          {tx("Indicator")}
          <select
            className={`${field} mt-1`}
            value={indicator}
            onChange={(e) => setIndicator(e.target.value as IndicatorKind | "")}
          >
            <option value="">{tx("All")}</option>
            {INDICATOR_KINDS.map((k) => (
              <option key={k.kind} value={k.kind}>
                {tl(k.label)}
              </option>
            ))}
          </select>
        </label>
        {filtered && (
          <Button variant="ghost" size="sm" type="button" onClick={clearFilters}>
            {tx("Clear filters")}
          </Button>
        )}
        {canEdit && (
          <Button type="button" className="ms-auto" onClick={startAdd}>
            <Plus className="size-4" /> {t("addItem")}
          </Button>
        )}
      </div>

      {filtered && (
        <div
          className="flex flex-wrap items-center gap-2"
          aria-label={tx("Active filters")}
          role="group"
        >
          {q && <FilterChip name={tx("Search")} value={q} onRemove={() => setQ("")} />}
          {quadrant && (
            <FilterChip
              name={tx("Quadrant")}
              value={tl(catLabel(quadrant))}
              onRemove={() => setQuadrant("")}
            />
          )}
          {ring && (
            <FilterChip
              name={tx("Ring")}
              value={t(`ring.${ring}` as never)}
              onRemove={() => setRing("")}
            />
          )}
          {indicator && (
            <FilterChip
              name={tx("Indicator")}
              value={tl(INDICATOR_KINDS.find((k) => k.kind === indicator)?.label ?? indicator)}
              onRemove={() => setIndicator("")}
            />
          )}
        </div>
      )}

      {canEdit && (
        <div className="sticky top-16 z-20 flex min-h-12 flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-3 py-2">
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              aria-label={tx("Select all shown")}
              disabled={progress !== null}
              checked={allVisibleSelected}
              onChange={(e) =>
                setSelected((ids) =>
                  e.target.checked
                    ? [...new Set([...ids, ...visibleIds])]
                    : ids.filter((id) => !visibleIds.includes(id)),
                )
              }
            />
            {tx("Select all shown")}
          </label>
          <span className="text-xs text-muted-foreground" role="status">
            {progress !== null
              ? tx("Moving {progress} of {length}…", { progress, length: selected.length })
              : tx("{length} of {length2} shown{v}", {
                  length: rows.length,
                  length2: items.length,
                  v: selected.length ? ` · ${selected.length} selected` : "",
                })}
          </span>
          {selected.length > 0 && (
            <>
              <select
                className={`${field} !w-auto`}
                aria-label={tx("Move type")}
                disabled={progress !== null}
                value={bulkKind}
                onChange={(e) => {
                  setBulkKind(e.target.value as "ring" | "quadrant");
                  setBulkTarget("");
                }}
              >
                <option value="ring">{tx("Move to ring")}</option>
                <option value="quadrant">{tx("Move to quadrant")}</option>
              </select>
              <select
                className={`${field} !w-auto`}
                aria-label={tx("Destination")}
                disabled={progress !== null}
                value={bulkTarget}
                onChange={(e) => setBulkTarget(e.target.value)}
              >
                <option value="">{tx("Choose")}</option>
                {bulkKind === "ring"
                  ? RINGS.map((r) => (
                      <option key={r} value={r}>
                        {t(`ring.${r}` as never)}
                      </option>
                    ))
                  : categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {tl(catLabel(cat.id))}
                      </option>
                    ))}
              </select>
              <Button
                disabled={!bulkTarget || progress !== null}
                onClick={() => {
                  setBulkReason("");
                  setBulkOpen(true);
                }}
              >
                {tx("Apply")}
              </Button>
              <Button
                variant="outline"
                disabled={progress !== null}
                onClick={() => setSelected([])}
              >
                {tx("Clear selection")}
              </Button>
            </>
          )}
        </div>
      )}

      {rows.length === 0 ? (
        <EmptyState
          icon={<SearchX className="size-5" />}
          title={filtered ? tx("No technologies match these filters.") : tx("No technologies yet.")}
          actions={
            <>
              {filtered && (
                <Button variant="outline" type="button" onClick={clearFilters}>
                  {tx("Clear filters")}
                </Button>
              )}
              {canEdit && (
                <Button type="button" onClick={startAdd}>
                  <Plus className="size-4" /> {t("addItem")}
                </Button>
              )}
            </>
          }
        >
          {filtered
            ? tx("Try removing a filter, or add the technology if it is not on the radar yet.")
            : undefined}
        </EmptyState>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {rows.map(({ item, kinds }) => (
            <li key={item.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              {canEdit && (
                <input
                  type="checkbox"
                  className="size-4"
                  aria-label={tx("Select {v}", { v: item.name })}
                  disabled={progress !== null}
                  checked={selected.includes(item.id)}
                  onChange={(e) =>
                    setSelected((ids) =>
                      e.target.checked ? [...ids, item.id] : ids.filter((id) => id !== item.id),
                    )
                  }
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-foreground">{item.name}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {tl(catLabel(item.quadrant))} · {t(`ring.${item.ring}` as never)} ·{" "}
                  {t(`status.${item.status}` as never)}
                </div>
              </div>
              {kinds.length > 0 && (
                <ul className="flex flex-wrap gap-1" aria-label={tx("Indicators")}>
                  {kinds
                    .filter((k) => k !== "new" && k !== "moved-in" && k !== "moved-out")
                    .map((k) => (
                      <li key={k}>
                        <StatusBadge tone={INDICATOR_TONE[k] ?? "neutral"}>
                          {INDICATOR_KINDS.find((x) => x.kind === k)?.label}
                        </StatusBadge>
                      </li>
                    ))}
                </ul>
              )}
              <div className="flex items-center gap-1">
                <Button asChild variant="outline" size="icon-sm">
                  <Link
                    to="/tech/$itemId"
                    params={{ itemId: item.id }}
                    aria-label={tx("Open the {name} page", { name: item.name })}
                  >
                    <ExternalLink className="size-4" />
                  </Link>
                </Button>
                {canEdit && (
                  <>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => {
                        setDraft(item);
                        setIsNew(false);
                      }}
                      aria-label={`${t("editItem")}: ${item.name}`}
                      type="button"
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:text-destructive"
                      onClick={async () => {
                        if (await confirm(tx("Delete {name}?", { name: item.name })))
                          await remove(item.id);
                      }}
                      aria-label={`${t("deleteItem")}: ${item.name}`}
                      type="button"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {draft && (
        // Shared edit workflow: prepareItemEdit validation, submission lock, saving/error
        // state, immutable base revision, and closing only after the save is confirmed.
        <ItemEditModal
          key={draft.id}
          item={draft}
          isNew={isNew}
          source="manage"
          onClose={() => setDraft(null)}
        />
      )}
    </SettingsCard>
  );
}
