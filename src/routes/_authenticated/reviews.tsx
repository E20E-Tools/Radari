import { guardFeatureRoute } from "@/lib/feature-provider";
import { PageHeading } from "@/components/PageHeading";
import { createFileRoute } from "@tanstack/react-router";
import { TeamWorkTabs } from "@/components/TeamWorkTabs";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BellRing, CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ExitPlanCard, OwnerReviewCard } from "@/components/ai-tools/WorkAiCards";
import { supabase } from "@/integrations/supabase/client";
import { useRadarStore } from "@/lib/radar-store";
import { useI18n } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { useTechnologyPolicy } from "@/lib/use-technology-policy";
import { RINGS, RING_TEXT_CLASS, type RingId } from "@/lib/radar-types";
import {
  badAdrLinks,
  buildRows,
  cycleDays,
  filterRows,
  monthCalendar,
  parseList,
  reviewStats,
  validateExtension,
  type Criticality,
  type CyclePolicy,
  type ReviewFilter,
  REVIEW_FILTERS,
  type ReviewRow,
  type Stewardship,
} from "@/lib/reviews";

export const Route = createFileRoute("/_authenticated/reviews")({
  staticData: { sitemap: false, feature: "reviews" },
  beforeLoad: () => guardFeatureRoute("reviews"),
  validateSearch: (s: Record<string, unknown>): { filter?: ReviewFilter } =>
    REVIEW_FILTERS.includes(s["filter"] as ReviewFilter)
      ? { filter: s["filter"] as ReviewFilter }
      : {},
  head: () => ({
    meta: [
      { title: "Review calendar — Tech Radar" },
      {
        name: "description",
        content: "Scheduled technology reviews, owners, review cycles and deprecation plans.",
      },
      { property: "og:title", content: "Review calendar — Tech Radar" },
      {
        property: "og:description",
        content: "Track overdue reviews, ownerless entries and planned retirements.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ReviewsPage,
});

const control =
  "w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground";
const CRITS: Criticality[] = ["low", "normal", "high", "critical"];

function ReviewsPage() {
  const { t, tx, tl } = useI18n();
  const { items } = useRadarStore();
  const { canEdit, isAdmin } = useAuth();
  const policy = useTechnologyPolicy();
  const mayEdit = (id: string) =>
    policy.data?.installed
      ? policy.data.items.some((c) => c.itemId === id && c.metadata)
      : policy.data?.installed === false && canEdit;
  const qc = useQueryClient();
  const today = new Date().toISOString().slice(0, 10);
  const [filter, setFilter] = useState<ReviewFilter>(Route.useSearch().filter ?? "all");
  const [month, setMonth] = useState(today.slice(0, 7));
  const [editing, setEditing] = useState<ReviewRow | null>(null);

  const stew = useQuery({
    queryKey: ["stewardship"],
    queryFn: async () => {
      const { data, error } = await supabase.from("technology_stewardship").select("*");
      if (error) throw error;
      return (data ?? []) as Stewardship[];
    },
  });
  const cycles = useQuery({
    queryKey: ["review-cycles"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("review_cycle_policy")
        .select("ring,criticality,cycle_days");
      if (error) throw error;
      return (data ?? []) as CyclePolicy[];
    },
  });
  const rows = useMemo(() => buildRows(items, stew.data ?? [], today), [items, stew.data, today]);
  const stats = reviewStats(rows, today);
  const list = filterRows(rows, filter, today).sort((a, b) =>
    (a.due ?? "9999").localeCompare(b.due ?? "9999"),
  );
  const cal = monthCalendar(rows, month);
  const name = (r: ReviewRow) => r.item.name;

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["technology-policy"] });
    void qc.invalidateQueries({ queryKey: ["stewardship"] });
    void qc.invalidateQueries({ queryKey: ["review-events"] });
  };
  const notify = async () => {
    const { data, error } = await supabase.rpc("review_notify_overdue");
    if (error) toast.error(error.message);
    else toast.success(tx("{data} owner notifications sent", { data }));
  };
  const complete = async (r: ReviewRow) => {
    const { data, error } = await supabase.rpc("review_complete", { _item: r.item.id, _note: "" });
    if (error) toast.error(error.message);
    else {
      toast.success(tx("Next review {data}", { data }));
      refresh();
    }
  };

  const [y = 2026, m = 1] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const shift = (d: number) => {
    const n = new Date(Date.UTC(y, m - 1 + d, 1));
    setMonth(n.toISOString().slice(0, 7));
  };
  const FILTERS: [ReviewFilter, string, number][] = [
    ["all", "All", stats.total],
    ["overdue", "Overdue", stats.overdue],
    ["ownerless", "No owner", stats.ownerless],
    ["due30", "Due in 30 days", stats.due30],
    ["unscheduled", "No review date", stats.unscheduled],
    ["retiring", "Planned retirements", stats.retiring],
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
      <TeamWorkTabs />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <PageHeading>{tx("Review calendar & ownership")}</PageHeading>
          <p className="mt-1 text-sm text-muted-foreground">
            {
              "Expired reviews are only flagged — nothing is archived, deleted or moved automatically."
            }
          </p>
        </div>
        {canEdit && (
          <Button variant="outline" size="sm" onClick={() => void notify()}>
            <BellRing className="me-1 size-4" />
            {tx("Notify owners of overdue reviews")}
          </Button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {FILTERS.map(([k, label, n]) => (
          <Button
            variant="ghost"
            key={k}
            onClick={() => setFilter(k)}
            aria-pressed={filter === k}
            className={`rounded-lg border p-3 text-start transition-colors ${filter === k ? "border-primary bg-primary/10" : "border-border bg-card/60 hover:bg-accent"}`}
          >
            <div
              className={`text-xl font-semibold ${k === "overdue" && n ? "text-destructive" : "text-foreground"}`}
            >
              {n}
            </div>
            <div className="text-xs text-muted-foreground">{tl(label)}</div>
          </Button>
        ))}
      </div>

      <section className="rounded-xl border border-border bg-card/60 p-3">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <CalendarDays className="size-4" />
            {month}
          </h2>
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label={tx("Previous month")}
              onClick={() => shift(-1)}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={tx("Next month")}
              onClick={() => shift(1)}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1 text-xs">
          {Array.from({ length: first.getUTCDay() }, (_, i) => (
            <div key={`p${i}`} />
          ))}
          {Array.from({ length: days }, (_, i) => {
            const d = `${month}-${String(i + 1).padStart(2, "0")}`;
            const evs = cal.get(d) ?? [];
            return (
              <div
                key={d}
                className={`min-h-16 rounded border p-1 ${d === today ? "border-primary" : "border-border"}`}
              >
                <div className="text-muted-foreground">{i + 1}</div>
                {evs.slice(0, 3).map((r) => (
                  <Button
                    variant="ghost"
                    key={r.item.id + (r.sunset === d ? "s" : "r")}
                    onClick={() => setEditing(r)}
                    className={`block w-full truncate text-start hover:underline ${
                      r.sunset === d ? "text-destructive" : RING_TEXT_CLASS[r.item.ring]
                    }`}
                  >
                    {r.sunset === d ? "⏻ " : ""}
                    {name(r)}
                  </Button>
                ))}
                {evs.length > 3 && <div className="text-muted-foreground">+{evs.length - 3}</div>}
              </div>
            );
          })}
        </div>
      </section>

      <section className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr>
              {["Technology", "Ring", "Owner", "Next review", "Plan", ""].map((h, i) => (
                <th key={i} className="p-2 text-start font-medium">
                  {tl(h)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.item.id} className="border-t border-border">
                <td className="p-2 font-medium text-foreground">{name(r)}</td>
                <td className={`p-2 ${RING_TEXT_CLASS[r.item.ring]}`}>
                  {t(`ring.${r.item.ring}` as never)}
                </td>
                <td className="p-2">
                  {r.ownerless ? (
                    <span className="text-destructive">{tx("No owner")}</span>
                  ) : (
                    r.owner || tx("Assigned user")
                  )}
                </td>
                <td className="p-2">
                  {r.due ? (
                    <span className={r.overdue ? "font-semibold text-destructive" : ""}>
                      {r.due}
                      {r.overdue ? ` · ${tl("overdue")} ${-(r.daysLeft ?? 0)}d` : ""}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">{tx("Not scheduled")}</span>
                  )}
                </td>
                <td className="p-2 text-xs">
                  {r.plan === "deprecation"
                    ? `${tl("Deprecation")}${r.sunset ? ` → ${r.sunset}` : ""}`
                    : r.plan === "adoption"
                      ? tx("Adoption")
                      : "—"}
                </td>
                <td className="p-2 text-end whitespace-nowrap">
                  <Button variant="ghost" size="sm" onClick={() => setEditing(r)}>
                    {mayEdit(r.item.id) ? tx("Edit") : tx("View")}
                  </Button>
                  {mayEdit(r.item.id) && (
                    <Button variant="ghost" size="sm" onClick={() => void complete(r)}>
                      {tx("Mark reviewed")}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
            {list.length === 0 && (
              <tr>
                <td colSpan={6} className="p-4 text-center text-muted-foreground">
                  {tx("Nothing here")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <CyclesPanel
        policies={cycles.data ?? []}
        isAdmin={isAdmin}
        onSaved={() => void qc.invalidateQueries({ queryKey: ["review-cycles"] })}
      />
      {editing && (
        <StewardDialog
          row={editing}
          stew={(stew.data ?? []).find((s) => s.item_id === editing.item.id) ?? null}
          canEdit={mayEdit(editing.item.id)}
          today={today}
          policies={cycles.data ?? []}
          onClose={() => setEditing(null)}
          onSaved={refresh}
        />
      )}
    </div>
  );
}

function CyclesPanel({
  policies,
  isAdmin,
  onSaved,
}: {
  policies: CyclePolicy[];
  isAdmin: boolean;
  onSaved: () => void;
}) {
  const { tx } = useI18n();
  const policy = useTechnologyPolicy();
  const maximum = policy.data?.installed ? 181 : 1095;
  const save = async (ring: RingId, crit: Criticality, v: string) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 7 || n > maximum) {
      toast.error(
        tx("Use 7–{maximum} days. Completion dates are capped at six calendar months.", {
          maximum,
        }),
      );
      return;
    }
    const { error } = await supabase.rpc("review_cycle_set", {
      _ring: ring,
      _criticality: crit,
      _days: n,
    });
    if (error) toast.error(error.message);
    else {
      toast.success(tx("Cycle saved"));
      onSaved();
    }
  };
  return (
    <section className="rounded-xl border border-border bg-card/60 p-3">
      <h2 className="mb-2 text-sm font-semibold text-foreground">
        {"Review cycles (days) by ring and criticality"}
      </h2>
      <div className="overflow-x-auto">
        <table className="text-sm">
          <thead>
            <tr>
              <th />
              {CRITS.map((c) => (
                <th key={c} className="p-1 text-xs font-medium text-muted-foreground">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {RINGS.map((r) => (
              <tr key={r}>
                <td className={`p-1 pe-3 text-xs uppercase ${RING_TEXT_CLASS[r]}`}>{r}</td>
                {CRITS.map((c) => (
                  <td key={c} className="p-1">
                    <input
                      type="number"
                      min={7}
                      max={maximum}
                      disabled={!isAdmin}
                      defaultValue={cycleDays(r, c, policies)}
                      key={`${r}${c}${cycleDays(r, c, policies)}`}
                      aria-label={`${r} ${c}`}
                      onBlur={(e) => {
                        if (Number(e.target.value) !== cycleDays(r, c, policies))
                          void save(r, c, e.target.value);
                      }}
                      className="w-20 rounded border border-input bg-background px-2 py-1 text-foreground disabled:opacity-70"
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!isAdmin && (
        <p className="mt-2 text-xs text-muted-foreground">{tx("Only admins can change cycles.")}</p>
      )}
    </section>
  );
}

function StewardDialog({
  row,
  stew,
  canEdit,
  today,
  policies,
  onClose,
  onSaved,
}: {
  row: ReviewRow;
  stew: Stewardship | null;
  canEdit: boolean;
  today: string;
  policies: CyclePolicy[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { tx, tl } = useI18n();
  const { user } = useAuth();
  const policy = useTechnologyPolicy();
  const { items } = useRadarStore();
  const [f, setF] = useState({
    owner_team: stew?.owner_team ?? row.owner,
    owner_user_id: stew?.owner_user_id ?? "",
    criticality: stew?.criticality ?? "normal",
    next_review: stew?.next_review ?? row.due ?? "",
    plan_kind: stew?.plan_kind ?? "none",
    replacement_id: stew?.replacement_id ?? "",
    migration_milestone: stew?.migration_milestone ?? "",
    sunset_date: stew?.sunset_date ?? "",
    dependencies: (stew?.dependencies ?? []).join("\n"),
    adr_links: (stew?.adr_links ?? []).join("\n"),
    reason: "",
  });
  const [ext, setExt] = useState({ date: "", reason: "" });
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  const events = useQuery({
    queryKey: ["review-events", row.item.id],
    queryFn: async () => {
      const { data } = await supabase
        .from("review_events")
        .select("id,kind,old_date,new_date,reason,created_at")
        .eq("item_id", row.item.id)
        .order("created_at", { ascending: false })
        .limit(30);
      return data ?? [];
    },
  });

  const save = async () => {
    const adr = parseList(f.adr_links);
    if (badAdrLinks(adr).length) {
      toast.error(tx("ADR links must start with https://"));
      return;
    }
    const { reason, ...rest } = f;
    const { error } = await supabase.rpc("stewardship_upsert", {
      _item: row.item.id,
      _p: { ...rest, dependencies: parseList(f.dependencies), adr_links: adr },
      _expected_revision: stew?.revision ?? 0,
      _reason: reason,
    });
    if (error)
      toast.error(
        error.message.includes("revision")
          ? "Someone else changed this — reopen to see the latest."
          : error.message,
      );
    else {
      toast.success(tx("Saved"));
      onSaved();
      onClose();
    }
  };
  const extend = async () => {
    const err = validateExtension(stew?.next_review ?? null, ext.date, ext.reason, today);
    if (err) {
      toast.error(
        {
          "reason-required": "A reason is required",
          "not-future": "Pick a future date",
          "not-later": "Must be after the current date",
          "invalid-date": "Invalid date",
        }[err],
      );
      return;
    }
    const { error } = await supabase.rpc("review_extend", {
      _item: row.item.id,
      _new: ext.date,
      _reason: ext.reason,
    });
    if (error) toast.error(error.message);
    else {
      toast.success(tx("Review extended"));
      onSaved();
      onClose();
    }
  };
  const field = (label: string, el: React.ReactNode) => (
    <label className="block space-y-1 text-xs text-muted-foreground">
      <span>{label}</span>
      {el}
    </label>
  );
  const dis = !canEdit;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{row.item.name}</DialogTitle>
        </DialogHeader>
        {(canEdit || (!!user && stew?.owner_user_id === user.id)) && (
          <div className="grid gap-3">
            <OwnerReviewCard
              itemId={row.item.id}
              onUseReason={canEdit ? (text) => set("reason", text) : undefined}
            />
            {canEdit && (row.item.ring === "hold" || f.plan_kind === "deprecation") && (
              <ExitPlanCard
                itemId={row.item.id}
                onApply={(p) => setF((prev) => ({ ...prev, ...p }))}
              />
            )}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {field(
            "Owner team",
            <input
              disabled={dis}
              className={control}
              value={f.owner_team}
              onChange={(e) => set("owner_team", e.target.value)}
              maxLength={120}
            />,
          )}
          {field(
            "Owner account",
            <div className="flex gap-2">
              <input
                disabled
                className={control}
                value={
                  f.owner_user_id ? (f.owner_user_id === user?.id ? "You" : "Assigned") : "None"
                }
              />
              {canEdit && !policy.data?.installed && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    set("owner_user_id", f.owner_user_id === user?.id ? "" : (user?.id ?? ""))
                  }
                >
                  {f.owner_user_id === user?.id ? tx("Unassign") : tx("Assign to me")}
                </Button>
              )}
            </div>,
          )}
          {field(
            "Criticality",
            <select
              disabled={dis}
              className={control}
              value={f.criticality}
              onChange={(e) => set("criticality", e.target.value)}
            >
              {CRITS.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>,
          )}
          {field(
            `${tl("Next review")} (${tl("cycle")} ${cycleDays(row.item.ring, f.criticality as Criticality, policies)}d)`,
            <input
              disabled={dis}
              type="date"
              className={control}
              value={f.next_review}
              onChange={(e) => set("next_review", e.target.value)}
            />,
          )}
          {field(
            "Plan",
            <select
              disabled={dis}
              className={control}
              value={f.plan_kind}
              onChange={(e) => set("plan_kind", e.target.value)}
            >
              <option value="none">{tx("None")}</option>
              <option value="adoption">{tx("Adoption plan")}</option>
              <option value="deprecation">{tx("Deprecation plan")}</option>
            </select>,
          )}
          {field(
            "Recommended replacement",
            <select
              disabled={dis}
              className={control}
              value={f.replacement_id}
              onChange={(e) => set("replacement_id", e.target.value)}
            >
              <option value="">—</option>
              {items
                .filter((i) => i.id !== row.item.id)
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
            </select>,
          )}
          {field(
            "Planned sunset date",
            <input
              disabled={dis}
              type="date"
              className={control}
              value={f.sunset_date}
              onChange={(e) => set("sunset_date", e.target.value)}
            />,
          )}
          {field(
            "Migration milestone",
            <input
              disabled={dis}
              className={control}
              value={f.migration_milestone}
              maxLength={500}
              onChange={(e) => set("migration_milestone", e.target.value)}
            />,
          )}
          {field(
            "Dependencies (one per line)",
            <textarea
              disabled={dis}
              rows={3}
              className={control}
              value={f.dependencies}
              onChange={(e) => set("dependencies", e.target.value)}
            />,
          )}
          {field(
            "ADR document links (https)",
            <textarea
              disabled={dis}
              rows={3}
              className={control}
              value={f.adr_links}
              onChange={(e) => set("adr_links", e.target.value)}
            />,
          )}
        </div>
        {canEdit && (
          <div className="space-y-2 border-t border-border pt-3">
            {field(
              "Reason (required if the review date changes)",
              <input
                className={control}
                value={f.reason}
                onChange={(e) => set("reason", e.target.value)}
              />,
            )}
            <Button onClick={() => void save()}>{tx("Save")}</Button>
          </div>
        )}
        {canEdit && stew && (
          <div className="grid gap-2 border-t border-border pt-3 sm:grid-cols-[auto_1fr_auto] sm:items-end">
            {field(
              "Extend to",
              <input
                type="date"
                className={control}
                value={ext.date}
                onChange={(e) => setExt((p) => ({ ...p, date: e.target.value }))}
              />,
            )}
            {field(
              "Documented reason",
              <input
                className={control}
                value={ext.reason}
                onChange={(e) => setExt((p) => ({ ...p, reason: e.target.value }))}
              />,
            )}
            <Button variant="outline" onClick={() => void extend()}>
              {tx("Extend review")}
            </Button>
          </div>
        )}
        <div className="border-t border-border pt-3">
          <h3 className="mb-1 text-sm font-semibold text-foreground">{tx("History")}</h3>
          <ul className="space-y-1 text-xs text-muted-foreground">
            {(events.data ?? []).map((e) => (
              <li key={e.id}>
                {e.created_at.slice(0, 10)} · {e.kind}
                {e.old_date || e.new_date ? ` · ${e.old_date ?? "—"} → ${e.new_date ?? "—"}` : ""}
                {e.reason ? ` · ${e.reason}` : ""}
              </li>
            ))}
            {!events.data?.length && <li>{tx("No history yet")}</li>}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  );
}
