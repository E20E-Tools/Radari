import { guardFeatureRoute, useFeatures } from "@/lib/feature-provider";
import { PageHeading } from "@/components/PageHeading";
import { AdminMfaRequired } from "@/components/AdminMfaRequired";
import { TeamWorkTabs } from "@/components/TeamWorkTabs";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Download, Save, Share2, Trash2 } from "lucide-react";
import { downloadText } from "@/lib/analyze";
import { toCsv } from "@/lib/metrics";
import { RingPill } from "@/components/analyze/AnalyzePage";
import { OwnerCell, SecurityPill } from "@/components/dashboard/parts";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useRadarStore, useCategoryLabel } from "@/lib/radar-store";
import { useAuth } from "@/lib/auth";
import { RINGS, type RingId, type RadarItem } from "@/lib/radar-types";
import {
  EMPTY_FILTERS,
  computeKpis,
  filterItems,
  isReviewOverdue,
  sanitizeFilters,
  summarizeBulk,
  type BulkResult,
  type DashboardFilters,
  type EditionRef,
} from "@/lib/dashboard";

export const Route = createFileRoute("/_authenticated/dashboard_/technologies")({
  staticData: { sitemap: false, feature: "dashboard" },
  beforeLoad: () => guardFeatureRoute("dashboard"),
  validateSearch: (s: Record<string, unknown>): { overdue?: boolean; unassigned?: boolean } => {
    const on = (v: unknown) => v === true || v === "1" || v === "true";
    return {
      ...(on(s["overdue"]) ? { overdue: true } : {}),
      ...(on(s["unassigned"]) ? { unassigned: true } : {}),
    };
  },
  head: () => ({
    meta: [
      { title: "Technology workbench — Tech Radar" },
      {
        name: "description",
        content: "Filter, save views of and bulk-update the technologies your team owns.",
      },
      { property: "og:title", content: "Technology workbench — Tech Radar" },
      {
        property: "og:description",
        content: "Track technologies needing review, owners and open governance requests.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <AdminMfaRequired>
      <WorkbenchPage />
    </AdminMfaRequired>
  ),
});

const control =
  "w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground";
interface SavedView {
  id: string;
  owner_id: string;
  name: string;
  team: string;
  filters: unknown;
  shared: boolean;
}

function WorkbenchPage() {
  const preset = Route.useSearch();
  const { items, categories } = useRadarStore();
  const catLabel = useCategoryLabel();
  const { user, isAdmin, canEdit } = useAuth();
  const qc = useQueryClient();
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState<DashboardFilters>(() => ({ ...EMPTY_FILTERS, ...preset }));
  const set = <K extends keyof DashboardFilters>(k: K, v: DashboardFilters[K]) =>
    setF((p) => ({ ...p, [k]: v }));

  const edition = useQuery({
    queryKey: ["dash-edition"],
    queryFn: async () => {
      const cur = await supabase
        .from("radar_current_publication")
        .select("publication_id")
        .maybeSingle();
      if (!cur.data) return null;
      const { data } = await supabase
        .from("radar_publication_items")
        .select("item_id,name,ring,quadrant")
        .eq("publication_id", cur.data.publication_id);
      return data ?? [];
    },
  });
  const editionMap = useMemo(
    () =>
      edition.data
        ? new Map<string, EditionRef>(
            edition.data.map((r) => [r.item_id, { ring: r.ring, quadrant: r.quadrant }]),
          )
        : null,
    [edition.data],
  );
  const archived = useMemo(
    () => (edition.data ?? []).filter((r) => !items.some((i) => i.id === r.item_id)),
    [edition.data, items],
  );

  const savedViewsOn = useFeatures().allowed("saved_views");
  const views = useQuery({
    queryKey: ["saved-views"],
    enabled: savedViewsOn,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("saved_views")
        .select("id,owner_id,name,team,filters,shared")
        .order("shared", { ascending: false })
        .order("name");
      if (error) throw error;
      return (data ?? []) as SavedView[];
    },
  });

  const rows = useMemo(
    () => filterItems(items, f, { today, edition: editionMap }),
    [items, f, today, editionMap],
  );
  const kpis = useMemo(() => computeKpis(rows, today), [rows, today]);

  const [viewName, setViewName] = useState("");
  const [viewTeam, setViewTeam] = useState("");
  const saveView = async (shared: boolean) => {
    if (!viewName.trim() || !user) return;
    const { error } = await supabase.from("saved_views").insert({
      owner_id: user.id,
      name: viewName.trim(),
      team: viewTeam.trim(),
      filters: JSON.parse(JSON.stringify(f)),
      shared,
    });
    if (error) {
      toast.error("Could not save the view (sharing is for admins only).");
      return;
    }
    toast.success("View saved");
    setViewName("");
    void qc.invalidateQueries({ queryKey: ["saved-views"] });
  };
  const deleteView = async (id: string) => {
    const { error } = await supabase.from("saved_views").delete().eq("id", id);
    if (error) toast.error("Not allowed");
    else void qc.invalidateQueries({ queryKey: ["saved-views"] });
  };

  // Bulk update — each record goes through the authorizing radar_mutate_item, so the server decides per item.
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [bulkRing, setBulkRing] = useState<"" | RingId>("");
  const [bulkOwner, setBulkOwner] = useState("");
  const [bulkReason, setBulkReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<BulkResult[] | null>(null);
  const toggle = (id: string) =>
    setSel((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const runBulk = async () => {
    if (!bulkReason.trim() || (!bulkRing && !bulkOwner.trim())) {
      toast.error("Choose a change and give a reason.");
      return;
    }
    setBusy(true);
    const targets = items.filter((i) => sel.has(i.id));
    const { data: revs } = await supabase
      .from("radar_items")
      .select("id,revision")
      .in(
        "id",
        targets.map((t) => t.id),
      );
    const revMap = new Map((revs ?? []).map((r) => [r.id, r.revision]));
    const out: BulkResult[] = [];
    for (const it of targets) {
      const next: RadarItem = {
        ...it,
        ...(bulkRing ? { ring: bulkRing } : {}),
        ...(bulkOwner.trim() ? { techChampion: bulkOwner.trim() } : {}),
      };
      const { error } = await supabase.rpc("radar_mutate_item", {
        _op: "update",
        _item: JSON.parse(JSON.stringify(next)),
        _expected_revision: revMap.get(it.id) as number,
        _reason: `[bulk] ${bulkReason.trim()}`,
        _source: "manage",
      });
      out.push({
        id: it.id,
        name: it.name,
        ok: !error,
        ...(error ? { error: error.message } : {}),
      });
    }
    setReport(out);
    setBusy(false);
    setSel(new Set());
    const s = summarizeBulk(out);
    toast[s.failed ? "warning" : "success"](`${s.ok} updated, ${s.failed} failed`);
  };

  const check = (
    k: "unassigned" | "overdue" | "newlyAdded" | "changedEdition" | "archived",
    label: string,
  ) => (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={f[k]} onChange={(e) => set(k, e.target.checked)} />
      {label}
    </label>
  );

  return (
    <div dir={"ltr"} className="mx-auto max-w-7xl space-y-6 px-4 py-8">
      <TeamWorkTabs />
      <div className="space-y-1">
        {/* Visible title removed for a cleaner page (owner request); kept for screen readers. */}
        <PageHeading className="sr-only">{"Technology workbench"}</PageHeading>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {`Showing ${rows.length} of ${items.length} technologies · ${kpis.overdue} review overdue · ${kpis.needingReview} needing review`}
        </p>
      </div>
      <section className="grid gap-3 rounded-lg border border-border bg-card p-4 md:grid-cols-4">
        <input
          className={control}
          placeholder="Search technologies"
          value={f.q}
          onChange={(e) => set("q", e.target.value)}
          aria-label="Search technologies"
        />
        <select
          className={control}
          value={f.section}
          onChange={(e) => set("section", e.target.value)}
          aria-label={"Section"}
        >
          <option value="">{"All sections"}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {catLabel(c.id)}
            </option>
          ))}
        </select>
        <select
          className={control}
          value={f.ring}
          onChange={(e) => set("ring", e.target.value as DashboardFilters["ring"])}
          aria-label={"Ring"}
        >
          <option value="">{"All rings"}</option>
          {RINGS.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <select
          className={control}
          value={f.security}
          onChange={(e) => set("security", e.target.value as DashboardFilters["security"])}
          aria-label={"Security approval"}
        >
          <option value="any">{"Any security status"}</option>
          <option value="approved">{"Security approved"}</option>
          <option value="not_approved">{"Not security approved"}</option>
        </select>
        <input
          className={control}
          placeholder={"Adoption owner"}
          value={f.owner}
          onChange={(e) => set("owner", e.target.value)}
          aria-label={"Adoption owner"}
        />
        <input
          className={control}
          placeholder={"Team / project"}
          value={f.team}
          onChange={(e) => set("team", e.target.value)}
          aria-label={"Team"}
        />
        <div className="flex flex-wrap gap-x-4 gap-y-2 md:col-span-2">
          {check("unassigned", "No owner")}
          {check("overdue", "Review overdue")}
          {check("newlyAdded", "Newly added")}
          {check("archived", "Archived (removed)")}
        </div>
        <div className="flex gap-2 md:col-span-4">
          <Button variant="outline" size="sm" onClick={() => setF(EMPTY_FILTERS)}>
            {"Clear filters"}
          </Button>
        </div>
      </section>

      {savedViewsOn && (
        <section className="rounded-lg border border-border bg-card p-4 space-y-3">
          <h2 className="font-semibold">{"Saved views"}</h2>
          <div className="flex flex-wrap gap-2">
            {(views.data ?? []).map((v) => (
              <span
                key={v.id}
                className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1 text-sm"
              >
                <Button
                  variant="ghost"
                  type="button"
                  className="hover:underline"
                  onClick={() => setF(sanitizeFilters(v.filters))}
                >
                  {v.shared && <Share2 className="me-1 inline h-3 w-3" aria-label={"Shared"} />}
                  {v.name}
                  {v.team ? ` · ${v.team}` : ""}
                </Button>
                {(v.owner_id === user?.id || (v.shared && isAdmin)) && (
                  <Button
                    variant="ghost"
                    type="button"
                    aria-label={"Delete view"}
                    onClick={() => void deleteView(v.id)}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                )}
              </span>
            ))}
            {!views.data?.length && (
              <span className="text-sm text-muted-foreground">{"No saved views yet."}</span>
            )}
          </div>
          <div className="grid gap-2 md:grid-cols-[1fr_1fr_auto_auto]">
            <input
              className={control}
              placeholder={"View name"}
              value={viewName}
              onChange={(e) => setViewName(e.target.value)}
              maxLength={80}
              aria-label={"View name"}
            />
            <input
              className={control}
              placeholder={"Team (optional)"}
              value={viewTeam}
              onChange={(e) => setViewTeam(e.target.value)}
              maxLength={80}
              aria-label={"Team"}
            />
            <Button size="sm" onClick={() => void saveView(false)}>
              <Save className="me-1 h-4 w-4" />
              {"Save for me"}
            </Button>
            {isAdmin && (
              <Button size="sm" variant="secondary" onClick={() => void saveView(true)}>
                <Share2 className="me-1 h-4 w-4" />
                {"Publish to team"}
              </Button>
            )}
          </div>
        </section>
      )}

      {canEdit && sel.size > 0 && (
        <section
          className="grid gap-2 rounded-lg border border-primary/40 bg-card p-4 md:grid-cols-4"
          aria-label={"Bulk update"}
        >
          <div className="text-sm font-medium md:col-span-4">{`${sel.size} selected`}</div>
          <select
            className={control}
            value={bulkRing}
            onChange={(e) => setBulkRing(e.target.value as "" | RingId)}
            aria-label={"New ring"}
          >
            <option value="">{"Keep ring"}</option>
            {RINGS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <input
            className={control}
            placeholder={"New owner"}
            value={bulkOwner}
            onChange={(e) => setBulkOwner(e.target.value)}
            aria-label={"New owner"}
          />
          <input
            className={control}
            placeholder={"Reason (required)"}
            value={bulkReason}
            onChange={(e) => setBulkReason(e.target.value)}
            aria-label={"Reason"}
          />
          <Button disabled={busy} onClick={() => void runBulk()}>
            {busy ? "…" : "Apply to selected"}
          </Button>
        </section>
      )}
      <p role="status" aria-atomic="true" className="sr-only">
        {report
          ? `Bulk update: ${summarizeBulk(report).ok} succeeded, ${summarizeBulk(report).failed} failed.`
          : ""}
      </p>
      {report && (
        <section className="rounded-lg border border-border bg-card p-4 text-sm">
          <div className="font-medium">
            {"Bulk result"}: {summarizeBulk(report).ok} ✓ · {summarizeBulk(report).failed} ✗
          </div>
          <ul className="mt-2 space-y-1">
            {summarizeBulk(report).failures.map((r) => (
              <li key={r.id} className="text-destructive">
                {r.name}: {r.error}
              </li>
            ))}
          </ul>
        </section>
      )}

      {f.archived ? (
        <section className="rounded-lg border border-border bg-card p-4">
          <h2 className="mb-2 font-semibold">
            {"In the current edition but removed from the live radar"}
          </h2>
          {archived.length ? (
            <ul className="text-sm">
              {archived.map((a) => (
                <li key={a.item_id}>
                  {a.name} · {a.ring}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{"None"}</p>
          )}
        </section>
      ) : (
        <>
          <div className="flex justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!rows.length}
              onClick={() =>
                downloadText(
                  toCsv(
                    [
                      "Name",
                      "Section",
                      "Ring",
                      "Owner",
                      "Security",
                      "Licence",
                      "Next review",
                      "Teams using",
                    ],
                    rows.map((i) => [
                      i.name ?? "",
                      catLabel(i.quadrant),
                      i.ring,
                      i.techChampion ?? "",
                      i.securityStatus ?? "",
                      i.license ?? "",
                      i.nextReviewDate ?? "",
                      i.teamsUsing ?? "",
                    ]),
                  ),
                  `technologies-${today}.csv`,
                )
              }
            >
              <Download className="me-1 h-4 w-4" aria-hidden />
              {`Download these ${rows.length} rows (CSV)`}
            </Button>
          </div>
          <div
            id="dash-table"
            className="scroll-mt-20 overflow-x-auto rounded-lg border border-border"
          >
            <table className="w-full text-sm">
              <caption className="sr-only">{`${rows.length} technologies`}</caption>
              <thead className="bg-muted text-start">
                <tr>
                  {canEdit && (
                    <th className="p-2">
                      <span className="sr-only">{"Select"}</span>
                    </th>
                  )}
                  <th className="p-2 text-start">{"Technology"}</th>
                  <th className="p-2 text-start">{"Section"}</th>
                  <th className="p-2 text-start">{"Ring"}</th>
                  <th className="p-2 text-start">{"Owner"}</th>
                  <th className="p-2 text-start">{"Security"}</th>
                  <th className="p-2 text-start">{"Next review"}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((i) => (
                  <tr key={i.id} className="border-t border-border">
                    {canEdit && (
                      <td className="p-2">
                        <input
                          type="checkbox"
                          checked={sel.has(i.id)}
                          onChange={() => toggle(i.id)}
                          aria-label={`Select ${i.name}`}
                        />
                      </td>
                    )}
                    <td className="p-2">
                      <Link
                        to="/tech/$itemId"
                        params={{ itemId: i.id }}
                        className="hover:underline"
                      >
                        {i.name}
                      </Link>
                    </td>
                    <td className="p-2">{catLabel(i.quadrant)}</td>
                    <td className="p-2">
                      <RingPill ring={i.ring} />
                    </td>
                    <td className="p-2">
                      {i.techChampion ? (
                        <OwnerCell value={i.techChampion} />
                      ) : (
                        <span className="text-muted-foreground">{"Unassigned"}</span>
                      )}
                    </td>
                    <td className="p-2">
                      <SecurityPill status={i.securityStatus} />
                    </td>
                    <td className="whitespace-nowrap p-2 tabular-nums">
                      {isReviewOverdue(i, today) ? (
                        <span className="inline-flex items-center gap-1 font-medium text-destructive">
                          <AlertTriangle className="size-3.5" aria-hidden />
                          {i.nextReviewDate}
                          <span className="text-xs">{"Overdue"}</span>
                        </span>
                      ) : (
                        i.nextReviewDate || "—"
                      )}
                    </td>
                  </tr>
                ))}
                {!rows.length && (
                  <tr>
                    <td colSpan={7} className="p-4 text-center text-muted-foreground">
                      {"No technologies match these filters."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
