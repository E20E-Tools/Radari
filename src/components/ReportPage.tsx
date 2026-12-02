import { useReportViewPreview } from "@/components/use-reports-views";
import { useI18n } from "@/lib/i18n";
import { ExitPlansSection } from "@/components/ExitPlansSection";
import { DecisionTimeSection } from "@/components/report/DecisionTimeSection";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Download, Eye, ListFilter, RefreshCw, Search } from "lucide-react";
import { ReportOptions } from "@/components/ReportOptions";
import { PageHeading } from "@/components/PageHeading";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ReadyReports } from "@/components/report/ReadyReports";
import { AiViewBuilder } from "@/components/ai-view/AiViewBuilder";
import { VIEW_HANDOFF_EVENT, hasViewHandoff } from "@/lib/ai-view-handoff";
import { PrintPdfButton } from "@/components/PrintPdfButton";
import { ReportContentsPicker } from "@/components/report/ReportContentsPicker";
import { TechnologyPicker } from "@/components/report/TechnologyPicker";
import { ReportPreview } from "@/components/report/ReportPreview";
import { ReportsSection, VisitorsSection } from "@/components/ReportsSection";
import { HoldReportSection } from "@/components/HoldReportSection";
import { ActivitySection } from "@/components/ActivitySection";
import { useRadarStore } from "@/lib/radar-store";
import { useBlips } from "@/lib/radar-geometry";
import { useAuth } from "@/lib/auth";
import { useFeatures } from "@/lib/feature-provider";
import { useFollows } from "@/lib/follows";
import { teamOptions } from "@/lib/team-filter";
import { supabase } from "@/integrations/supabase/client";
import { RINGS, STATUSES } from "@/lib/radar-types";
import { reportTables, type ReportActivity, type ReportPart } from "@/lib/report-data";
import {
  DEFAULT_REPORT_FIELDS,
  EMPTY_REPORT_FILTERS,
  filterReportItems,
  inReportDateRange,
  selectedReportItems,
  type ReportFilters,
  type ReportField,
} from "@/lib/report-filters";
import type { TextReportFormat } from "@/lib/report-serialization";

const field =
  "w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
type Format = TextReportFormat | "xlsx" | "docx";

export function ReportPage({ embedded = false }: { embedded?: boolean }) {
  const { tl, tx } = useI18n();
  const { items, categories, settings } = useRadarStore();
  const { isAdmin, user } = useAuth();
  const features = useFeatures();
  const { ids: followed } = useFollows();
  const [filters, setFilters] = useState<ReportFilters>({ ...EMPTY_REPORT_FILTERS });
  const [selected, setSelected] = useState<string[] | null>(null);
  const [fields, setFields] = useState<ReportField[]>([...DEFAULT_REPORT_FIELDS]);
  const [parts, setParts] = useState<ReportPart[]>(["technologies", "summary", "timeline"]);
  const [format, setFormat] = useState<Format>("xlsx");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState("");
  const [activity, setActivity] = useState<ReportActivity[]>([]);
  const [activityState, setActivityState] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [activityAction, setActivityAction] = useState("");
  const [activityActor, setActivityActor] = useState("");
  const [activityOutcome, setActivityOutcome] = useState("");
  const [activityFrom, setActivityFrom] = useState("");
  const [activityTo, setActivityTo] = useState("");
  const [activityTarget, setActivityTarget] = useState("");
  const [activitySource, setActivitySource] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const allowed = isAdmin && features.ready && features.allowed("reports_activity");
  const needsActivity = parts.includes("activity");
  const aiReports = features.allowed("ai_report_builder");
  // Archy hands a built report to this screen; open the Ask AI tab so it is shown at once.
  // A Settings › Appearance preview opens the tab that shows the chosen view.
  const previewPart = useReportViewPreview()?.[0];
  const [tab, setTab] = useState(
    (previewPart === "figures" || previewPart === "daily") && features.allowed("visitor_analytics")
      ? "visitors"
      : previewPart === "mix" || previewPart === "quarterCompare"
        ? "analytics"
        : "ready",
  );
  useEffect(() => {
    const uid = user?.id;
    if (!aiReports || !uid) return;
    const open = () => {
      if (hasViewHandoff(uid, "report")) setTab("ask-ai");
    };
    open();
    window.addEventListener(VIEW_HANDOFF_EVENT, open);
    return () => window.removeEventListener(VIEW_HANDOFF_EVENT, open);
  }, [aiReports, user?.id]);
  useEffect(() => {
    if (!allowed || !needsActivity) return;
    let active = true;
    setActivityState("loading");
    void supabase
      .from("admin_activity")
      .select("created_at,email,action,target,details,source,outcome,trusted,tx_id")
      .order("created_at", { ascending: false })
      .limit(300)
      .then(({ data, error }) => {
        if (!active) return;
        setActivity(data ?? []);
        setActivityState(error ? "error" : "ready");
      });
    return () => {
      active = false;
    };
  }, [allowed, needsActivity]);
  const matches = useMemo(
    () => filterReportItems(items, filters, followed),
    [items, filters, followed],
  );
  const chosen = useMemo(() => selectedReportItems(matches, selected), [matches, selected]);
  const datesValid =
    (!filters.reviewFrom || !filters.reviewTo || filters.reviewFrom <= filters.reviewTo) &&
    (!filters.historyFrom || !filters.historyTo || filters.historyFrom <= filters.historyTo) &&
    (!activityFrom || !activityTo || activityFrom <= activityTo);
  const shownActivity = activity.filter(
    (row) =>
      (!activityAction || row.action === activityAction) &&
      (!activityActor || row.email === activityActor) &&
      (!activityOutcome || row.outcome === activityOutcome) &&
      (!activityTarget || row.target === activityTarget) &&
      (!activitySource || row.source === activitySource) &&
      ((!activityFrom && !activityTo) ||
        inReportDateRange(row.created_at, activityFrom, activityTo)),
  );
  const tables = reportTables(parts, chosen, categories, shownActivity, {
    fields,
    historyFrom: filters.historyFrom,
    historyTo: filters.historyTo,
  });
  const blips = useBlips(chosen);
  const teams = useMemo(() => teamOptions(items), [items]);
  const filterItems = (key: keyof ReportFilters, value: string | boolean) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setSelected(null);
  };
  const options = (
    key: "badge" | "techChampion" | "license" | "securityStatus" | "recommendedAlternative",
  ) => [...new Set(items.map((item) => item[key]).filter((v): v is string => Boolean(v)))].sort();
  const filterSelect = (
    key: keyof ReportFilters,
    label: string,
    values: { value: string; label: string }[],
  ) => (
    <label className="min-w-0 space-y-1 text-xs font-medium" key={key}>
      {label}
      <select
        aria-label={label}
        className={field}
        value={String(filters[key])}
        onChange={(e) => filterItems(key, e.target.value)}
      >
        <option value="">{tx("All")}</option>
        {values.map((v) => (
          <option key={v.value} value={v.value}>
            {tl(v.label)}
          </option>
        ))}
      </select>
    </label>
  );
  const activitySelect = (
    label: string,
    value: string,
    set: (value: string) => void,
    values: string[],
  ) => (
    <label className="min-w-0 space-y-1 text-xs font-medium">
      {label}
      <select
        aria-label={label}
        className={field}
        value={value}
        onChange={(e) => set(e.target.value)}
      >
        <option value="">{tx("All")}</option>
        {[...new Set(values.filter(Boolean))].sort().map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </label>
  );
  const hasData =
    (chosen.length > 0 &&
      tables.some((table) => table.name !== "Admin activity" && table.rows.length > 0)) ||
    (needsActivity && shownActivity.length > 0);
  const canExport =
    allowed &&
    parts.length > 0 &&
    hasData &&
    datesValid &&
    (!parts.includes("technologies") || fields.length > 0) &&
    (!needsActivity || activityState === "ready");
  const exportReport = async () => {
    if (!canExport || busy) return;
    setBusy(true);
    setError("");
    try {
      if (format === "docx" && !preview) {
        setPreview(true);
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
      }
      if (needsActivity) {
        const audit = await supabase.rpc("audit_log_export", { _rows: shownActivity.length });
        if (audit.error) throw new Error("Activity export could not be recorded. Please retry.");
      }
      const name = `radar-report-${new Date().toISOString().slice(0, 10)}`;
      const { exportExcel, exportTextReport, exportWord } = await import("@/lib/report-export");
      if (format === "xlsx") await exportExcel(tables, name);
      else if (format === "docx" && root.current)
        await exportWord(settings.title + " — report", tables, root.current, name);
      else if (format !== "docx")
        exportTextReport(tables, format, settings.title + " — report", name);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export failed. Please retry.");
    } finally {
      if (format === "docx" && !preview) setPreview(false);
      setBusy(false);
    }
  };
  if (!features.ready)
    return (
      <p role="status" className="py-6 text-muted-foreground">
        {tx("Loading reports…")}
      </p>
    );
  if (!allowed)
    return (
      <p role="alert" className="py-6 text-muted-foreground">
        {tx("Reports are unavailable for this account.")}
      </p>
    );
  return (
    <div className={embedded ? "py-6" : "mx-auto max-w-7xl px-4 py-8 sm:px-6"}>
      <div className="mb-5 flex flex-wrap items-center gap-3 print:hidden">
        {!embedded && (
          <Button asChild variant="outline" size="sm">
            <Link to="/manage" search={{ section: "activity", tab: "reports" }}>
              <ArrowLeft className="size-4" />
              {tx("Settings")}
            </Link>
          </Button>
        )}
        {/* Inside Settings the section header already says "Reports"; keep a heading for screen readers only. */}
        <PageHeading level={embedded ? 2 : 1} className={embedded ? "sr-only" : ""}>
          {tx("Reports")}
        </PageHeading>
        <span className="ms-auto text-sm text-muted-foreground">
          {tx("{n} technologies", { n: items.length })}
        </span>
      </div>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList
          className="mb-5 flex h-auto w-full justify-start gap-1 overflow-x-auto whitespace-nowrap [scrollbar-width:thin] print:hidden"
          aria-label={tx("Report views")}
        >
          <TabsTrigger value="ready">{tx("Ready reports")}</TabsTrigger>
          {aiReports && <TabsTrigger value="ask-ai">{tx("Ask AI")}</TabsTrigger>}
          <TabsTrigger value="builder">{tx("Report builder")}</TabsTrigger>
          <TabsTrigger value="analytics">{tx("Radar analysis")}</TabsTrigger>
          <TabsTrigger value="activity">{tx("Activity & sign-ins")}</TabsTrigger>
          <TabsTrigger value="exit">{tx("Exit plans")}</TabsTrigger>
          {features.allowed("requests") && (
            <TabsTrigger value="decisions">{tx("Decision time")}</TabsTrigger>
          )}
          {features.allowed("team_usage") && (
            <TabsTrigger value="hold">{tx("Hold compliance")}</TabsTrigger>
          )}
          {features.allowed("visitor_analytics") && (
            <TabsTrigger value="visitors">{tx("Visitors & searches")}</TabsTrigger>
          )}
        </TabsList>
        <TabsContent value="ready">
          <ReadyReports />
        </TabsContent>
        {aiReports && (
          <TabsContent value="ask-ai">
            <AiViewBuilder kind="report" />
          </TabsContent>
        )}
        <TabsContent value="builder">
          <section
            aria-label={tx("Report filters")}
            className="space-y-4 border-y border-border py-5 print:hidden"
          >
            <div className="flex flex-wrap items-center gap-3">
              <ListFilter className="size-4 text-muted-foreground" />
              <h3 className="text-sm font-semibold">{tx("1. Choose data")}</h3>
              <Button
                variant="ghost"
                size="sm"
                className="ms-auto"
                onClick={() => {
                  setFilters({ ...EMPTY_REPORT_FILTERS });
                  setSelected(null);
                }}
              >
                <RefreshCw className="size-4" />
                {tx("Reset filters")}
              </Button>
            </div>
            <label className="relative block">
              <Search className="pointer-events-none absolute start-3 top-2.5 size-4 text-muted-foreground" />
              <input
                className={field + " ps-9"}
                aria-label={tx("Search report data")}
                placeholder={tx("Search technologies, descriptions, teams…")}
                value={filters.query}
                onChange={(e) => filterItems("query", e.target.value)}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {filterSelect(
                "quadrant",
                "Quadrant",
                categories.map((c) => ({ value: c.id, label: c.name })),
              )}
              {filterSelect(
                "ring",
                "Ring",
                RINGS.map((v) => ({ value: v, label: v })),
              )}
              {filterSelect(
                "status",
                "Change status",
                STATUSES.map((v) => ({ value: v, label: v })),
              )}
              {filterSelect(
                "team",
                "Team",
                teams.map((v) => ({ value: v.slug, label: v.label })),
              )}
            </div>
            <ReportOptions
              title={tx("More filters")}
              summary={
                Object.entries(filters).filter(
                  ([key, value]) =>
                    !["query", "quadrant", "ring", "status", "team"].includes(key) &&
                    Boolean(value),
                ).length
                  ? tx("Filters applied")
                  : undefined
              }
            >
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {filterSelect(
                  "tag",
                  "Tag",
                  [...new Set(items.flatMap((i) => i.tags))]
                    .sort()
                    .map((v) => ({ value: v, label: v })),
                )}
                {(
                  [
                    ["badge", "Label"],
                    ["techChampion", "Technology champion"],
                    ["license", "License"],
                    ["securityStatus", "Security status"],
                    ["recommendedAlternative", "Recommended alternative"],
                  ] as const
                ).map(([key, label]) =>
                  filterSelect(
                    key,
                    label,
                    options(key).map((v) => ({ value: v, label: v })),
                  ),
                )}
                {filterSelect("documentation", "Documentation", [
                  { value: "yes", label: tx("Provided") },
                  { value: "no", label: tx("Missing") },
                ])}
                {filterSelect("adr", "ADR link", [
                  { value: "yes", label: tx("Provided") },
                  { value: "no", label: tx("Missing") },
                ])}
                {(
                  [
                    ["reviewFrom", "Review date from"],
                    ["reviewTo", "Review date to"],
                    ["historyFrom", "Change date from"],
                    ["historyTo", "Change date to"],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="space-y-1 text-xs font-medium">
                    {tl(label)}
                    <input
                      type="date"
                      aria-label={tl(label)}
                      className={field}
                      value={filters[key]}
                      onChange={(e) => filterItems(key, e.target.value)}
                    />
                  </label>
                ))}
              </div>
              {features.allowed("follows") && (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={filters.followedOnly}
                    onChange={(e) => filterItems("followedOnly", e.target.checked)}
                  />
                  {tx("Followed technologies only")}
                </label>
              )}
            </ReportOptions>
          </section>
          <h3 className="pt-5 text-sm font-semibold print:hidden">{tx("2. Review selection")}</h3>
          <ReportContentsPicker
            parts={parts}
            setParts={setParts}
            fields={fields}
            setFields={setFields}
          />
          {needsActivity && (
            <fieldset className="border-b border-border py-5 print:hidden">
              <legend className="text-sm font-semibold">
                {tx("Activity filters · latest 300 records")}
              </legend>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {activitySelect(
                  "Activity action",
                  activityAction,
                  setActivityAction,
                  activity.map((r) => r.action),
                )}
                {activitySelect(
                  "Activity user",
                  activityActor,
                  setActivityActor,
                  activity.map((r) => r.email ?? ""),
                )}
                {activitySelect(
                  "Activity outcome",
                  activityOutcome,
                  setActivityOutcome,
                  activity.map((r) => r.outcome ?? ""),
                )}
                {activitySelect(
                  "Activity target",
                  activityTarget,
                  setActivityTarget,
                  activity.map((r) => r.target ?? ""),
                )}
                {activitySelect(
                  "Activity source",
                  activitySource,
                  setActivitySource,
                  activity.map((r) => r.source ?? ""),
                )}
                <label className="space-y-1 text-xs">
                  {tx("Activity from")}
                  <input
                    type="date"
                    aria-label={tx("Activity from")}
                    className={field}
                    value={activityFrom}
                    onChange={(e) => setActivityFrom(e.target.value)}
                  />
                </label>
                <label className="space-y-1 text-xs">
                  {tx("Activity to")}
                  <input
                    type="date"
                    aria-label={tx("Activity to")}
                    className={field}
                    value={activityTo}
                    onChange={(e) => setActivityTo(e.target.value)}
                  />
                </label>
              </div>
              {activityState === "loading" && <p role="status">{tx("Loading activity…")}</p>}
              {activityState === "error" && (
                <p role="alert" className="text-destructive">
                  {tx("Could not load activity. Unselect and select Admin activity to retry.")}
                </p>
              )}
            </fieldset>
          )}
          <TechnologyPicker
            matches={matches}
            chosen={chosen}
            selected={selected}
            setSelected={setSelected}
            categories={categories}
          />
          <div className="flex flex-wrap items-center gap-3 border-b border-border py-4 pe-16 sm:pe-0 print:hidden">
            <span role="status" className="text-sm text-muted-foreground">
              {tx("{length} matching · {length2} selected", {
                length: matches.length,
                length2: chosen.length,
              })}
            </span>
            <Button
              variant="outline"
              size="sm"
              className="ms-auto"
              aria-expanded={preview}
              aria-controls="report-preview"
              onClick={() => setPreview((value) => !value)}
            >
              <Eye className="size-4" />
              {preview ? tx("Hide preview") : tx("Preview report")}
            </Button>
          </div>
          <h3 className="pt-5 text-sm font-semibold print:hidden">{tx("3. Export")}</h3>
          <div className="flex flex-wrap items-end gap-3 py-4 print:hidden">
            <label className="min-w-0 space-y-1 text-xs font-medium">
              {tx("File format")}
              <select
                className={field}
                aria-label={tx("Report file format")}
                value={format}
                onChange={(e) => setFormat(e.target.value as Format)}
              >
                {(
                  [
                    ["xlsx", "Excel (.xlsx)"],
                    ["csv", "CSV (.csv)"],
                    ["json", "JSON (.json)"],
                    ["docx", "Word (.docx)"],
                    ["html", "HTML (.html)"],
                    ["md", "Markdown (.md)"],
                    ["txt", "Text (.txt)"],
                  ] as const
                ).map(([v, label]) => (
                  <option key={v} value={v}>
                    {tl(label)}
                  </option>
                ))}
              </select>
            </label>
            <Button disabled={!canExport || busy} onClick={() => void exportReport()}>
              <Download className="size-4" />
              {busy ? tx("Preparing…") : tx("Download report")}
            </Button>
            <PrintPdfButton title={settings.title + " report"} disabled={!canExport || busy} />
          </div>
          {!datesValid && (
            <p role="alert" className="mb-4 text-destructive">
              {tx("The end date must be on or after the start date.")}
            </p>
          )}
          {parts.includes("technologies") && !fields.length && (
            <p role="alert" className="mb-4 text-destructive">
              {tx("Select at least one technology column.")}
            </p>
          )}
          {error && (
            <p role="alert" className="mb-4 text-destructive">
              {error}
            </p>
          )}
          <ReportPreview
            root={root}
            preview={preview}
            settings={settings}
            chosen={chosen}
            parts={parts}
            blips={blips}
            tables={tables}
          />
        </TabsContent>
        <TabsContent value="analytics">
          <ReportsSection reportItems={chosen} />
        </TabsContent>
        <TabsContent value="activity">
          <ActivitySection />
        </TabsContent>
        <TabsContent value="exit">
          <ExitPlansSection />
        </TabsContent>
        {features.allowed("requests") && (
          <TabsContent value="decisions">
            <DecisionTimeSection />
          </TabsContent>
        )}
        {features.allowed("team_usage") && (
          <TabsContent value="hold">
            <HoldReportSection />
          </TabsContent>
        )}
        {features.allowed("visitor_analytics") && (
          <TabsContent value="visitors">
            <VisitorsSection />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
