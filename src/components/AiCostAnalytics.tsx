import { useI18n } from "@/lib/i18n";
import { lazy, Suspense, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

// Recharts is heavy; load the chart components only when this panel renders.
const CostTrendChart = lazy(() =>
  import("@/components/ai-cost-charts").then((m) => ({ default: m.CostTrendChart })),
);
const CostGroupChart = lazy(() =>
  import("@/components/ai-cost-charts").then((m) => ({ default: m.CostGroupChart })),
);
const chartFallback = <div className="h-full w-full animate-pulse rounded-md bg-muted/40" />;
import { Download, ChevronLeft, ChevronRight, Save } from "lucide-react";
import { Button } from "./ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import { AdminMfaRequired } from "./AdminMfaRequired";
import {
  getAiCostReport,
  getAiPrices,
  saveAiPrice,
  saveAiCostThresholds,
  exportAiCosts,
} from "@/lib/ai-cost.functions";
import {
  PROVIDERS,
  usd,
  remainingBudget,
  spendWarnings,
  type CostFilters,
  type CostGroup,
} from "@/lib/ai-cost";
import { toast } from "sonner";
import {
  SettingRow,
  SettingsCard,
  SettingsSubheading,
  SettingsToolbar,
} from "@/components/manage/settings-ui";

const field =
  "mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground";
// Phones: the floating assistant button sits over the rightmost ~4.75rem of the
// screen, so the wide-table scroller is narrowed by that strip until the layout
// is wider. Margin (not padding) is what matters here: padding inside a
// horizontal scroller is swallowed once the table is scrolled to the end.
const tableWrap = "overflow-x-auto me-20 md:me-0";
const startDate = () => new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
export function AiCostAnalytics({ reportOnly = false }: { reportOnly?: boolean }) {
  return (
    <AdminMfaRequired>
      <CostView reportOnly={reportOnly} />
    </AdminMfaRequired>
  );
}
function CostView({ reportOnly }: { reportOnly: boolean }) {
  const { tx, tl } = useI18n();
  const getReport = useServerFn(getAiCostReport);
  const getPrices = useServerFn(getAiPrices);
  const savePrice = useServerFn(saveAiPrice);
  const saveThresholds = useServerFn(saveAiCostThresholds);
  const exportCosts = useServerFn(exportAiCosts);
  const qc = useQueryClient();
  const [from, setFrom] = useState(startDate);
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [provider, setProvider] = useState("");
  const [model, setModel] = useState("");
  const [userId, setUserId] = useState("");
  const [status, setStatus] = useState("");
  const [grain, setGrain] = useState<CostFilters["grain"]>("day");
  const [offset, setOffset] = useState(0);
  const [filter, setFilter] = useState<CostFilters>(() => ({
    from: `${startDate()}T00:00:00.000Z`,
    to: new Date(Date.now() + 86400000).toISOString().slice(0, 10) + "T00:00:00.000Z",
    grain: "day",
    limit: 50,
    offset: 0,
  }));
  const [busy, setBusy] = useState(false);
  const [price, setPrice] = useState({
    model: "",
    input: "",
    output: "",
    effective: "",
    reason: "",
  });
  const [thresholds, setThresholds] = useState("");
  const query = useQuery({
    queryKey: ["ai-cost-report", filter, offset],
    queryFn: () => getReport({ data: { ...filter, offset } }),
    retry: false,
  });
  const pricing = useQuery({
    queryKey: ["ai-cost-prices"],
    queryFn: () => getPrices(),
    enabled: !reportOnly,
    retry: false,
  });
  const r = query.data;
  const apply = () => {
    try {
      const end = new Date(`${to}T00:00:00.000Z`);
      end.setUTCDate(end.getUTCDate() + 1);
      setFilter({
        from: new Date(`${from}T00:00:00.000Z`).toISOString(),
        to: end.toISOString(),
        provider: provider ? (provider as CostFilters["provider"]) : undefined,
        model: model.trim() || undefined,
        userId: userId.trim() || undefined,
        status: status ? (status as CostFilters["status"]) : undefined,
        grain,
        limit: 50,
        offset: 0,
      });
      setOffset(0);
    } catch {
      toast.error(tx("Choose valid dates."));
    }
  };
  const download = async () => {
    setBusy(true);
    try {
      const { csv } = await exportCosts({ data: filter });
      const url = URL.createObjectURL(
        new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "ai-cost-report.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tx("Export failed."));
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    setBusy(true);
    try {
      await savePrice({
        data: {
          model: price.model,
          input: Number(price.input),
          output: Number(price.output),
          effective: price.effective
            ? new Date(price.effective).toISOString()
            : new Date().toISOString(),
          reason: price.reason,
        },
      });
      setPrice({ model: "", input: "", output: "", effective: "", reason: "" });
      await qc.invalidateQueries({ queryKey: ["ai-cost-prices"] });
      toast.success(tx("Pricing saved."));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tx("Pricing not saved."));
    } finally {
      setBusy(false);
    }
  };
  const cards = r
    ? [
        ["Actual · provider-reported", usd(r.summary.actual_usd)],
        ["Estimated spending", usd(r.summary.estimated_usd)],
        ["Legacy · unknown basis", usd(r.summary.legacy_usd)],
        ["Unpriced / unknown requests", String(r.summary.unknown_requests)],
        ["Successful / failed", `${r.summary.success} / ${r.summary.failed}`],
        ["Average known cost / request", usd(r.summary.average_known_usd)],
        [
          "Input / output tokens",
          `${r.summary.input_tokens.toLocaleString()} / ${r.summary.output_tokens.toLocaleString()}`,
        ],
        ["Total tokens", (r.summary.input_tokens + r.summary.output_tokens).toLocaleString()],
        [
          "Provider calls / budgeted jobs",
          `${r.summary.provider_calls ?? tx("Unknown")} / ${r.summary.requests}`,
        ],
      ]
    : [];
  const groups = (dimension: string) => r?.groups.filter((g) => g.dimension === dimension) ?? [];
  return (
    <SettingsCard
      layout="stack"
      title={reportOnly ? tx("AI cost report") : tx("AI Cost Analytics")}
      actions={
        <Button
          variant="outline"
          onClick={() => void download()}
          disabled={busy || !r || r.groups_truncated}
        >
          <Download size={16} />
          {tx("Export CSV")}
        </Button>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <SettingsToolbar label={tx("AI cost filters")}>
          <label className="text-xs text-muted-foreground">
            {tx("From · UTC")}
            <input
              type="date"
              required
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className={field}
            />
          </label>
          <label className="text-xs text-muted-foreground">
            {tx("To · UTC")}
            <input
              type="date"
              required
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className={field}
            />
          </label>
          <label className="text-xs text-muted-foreground">
            {tx("Provider")}
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              className={field}
            >
              <option value="">{tx("All providers")}</option>
              {[...PROVIDERS, "unknown"].map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-muted-foreground">
            {tx("Status")}
            <select value={status} onChange={(e) => setStatus(e.target.value)} className={field}>
              <option value="">{tx("All statuses")}</option>
              {["ok", "error", "timeout", "cancelled", "running"].map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-muted-foreground">
            {tx("Model")}
            <input
              value={model}
              maxLength={200}
              onChange={(e) => setModel(e.target.value)}
              className={field}
            />
          </label>
          <label className="text-xs text-muted-foreground">
            {tx("User ID")}
            <input
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              className={field}
              placeholder={tx("All users")}
            />
          </label>
          <label className="text-xs text-muted-foreground">
            {tx("Period")}
            <select
              value={grain}
              onChange={(e) => setGrain(e.target.value as CostFilters["grain"])}
              className={field}
            >
              <option value="day">{tx("Daily")}</option>
              <option value="week">{tx("Weekly")}</option>
              <option value="month">{tx("Monthly")}</option>
            </select>
          </label>
          <div className="flex items-end">
            <Button type="submit" disabled={query.isFetching}>
              {tx("Apply filters")}
            </Button>
          </div>
        </SettingsToolbar>
      </form>
      <p className="mt-3 text-xs text-muted-foreground">
        {tx(
          "Organization: Technology Radar · USD · Provider-reported costs are not invoice-reconciled payments. Legacy and unpriced usage make totals incomplete.",
        )}
      </p>
      {query.isPending && (
        <p className="py-8 text-sm" role="status">
          {tx("Loading AI costs…")}
        </p>
      )}
      {query.error && (
        <p className="mt-4 text-sm text-destructive" role="alert">
          {query.error.message}
        </p>
      )}
      {r && (
        <>
          <div className="mt-6 grid grid-cols-2 gap-x-5 gap-y-6 lg:grid-cols-4">
            {cards.map(([label, value]) => (
              <div key={label} className="min-w-0 border-b border-border pb-3">
                <p className="text-xs text-muted-foreground">{tl(label ?? "")}</p>
                <p className="mt-2 break-words text-lg font-semibold tabular-nums">{value}</p>
              </div>
            ))}
          </div>
          {r.summary.requests === 0 && (
            <p className="mt-4 text-sm text-muted-foreground">
              {tx("No AI usage recorded for these filters.")}
            </p>
          )}
          {r.groups_truncated && (
            <p role="alert" className="mt-4 text-sm text-destructive">
              {tx("Group results are incomplete. Narrow the date range or filters.")}
            </p>
          )}
          <Tabs defaultValue="trends" className="mt-6">
            <TabsList className="flex h-auto flex-wrap" aria-label={tx("AI cost views")}>
              <TabsTrigger value="trends">{tx("Trends")}</TabsTrigger>
              <TabsTrigger value="providers">{tx("Providers")}</TabsTrigger>
              <TabsTrigger value="models">{tx("Models")}</TabsTrigger>
              <TabsTrigger value="requests">{tx("Requests")}</TabsTrigger>
              {!reportOnly && <TabsTrigger value="pricing">{tx("Pricing & budgets")}</TabsTrigger>}
            </TabsList>
            <TabsContent value="trends">
              <div className="h-64 w-full min-w-0 pt-4">
                <Suspense fallback={chartFallback}>
                  <CostTrendChart data={r.trend} />
                </Suspense>
              </div>
              <div className={tableWrap}>
                <table className="mt-4 w-full text-left text-xs">
                  <caption className="sr-only">{tx("Spending trends by UTC period")}</caption>
                  <thead>
                    <tr>
                      {["UTC period", "Requests", "Actual", "Estimated", "Legacy", "Unknown"].map(
                        (h) => (
                          <th key={h} className="p-2">
                            {tl(h)}
                          </th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {r.trend.map((t) => (
                      <tr key={t.bucket} className="border-t border-border">
                        <td className="p-2">{t.bucket.slice(0, 10)}</td>
                        <td className="p-2 whitespace-nowrap">{t.requests}</td>
                        <td className="p-2 whitespace-nowrap">{usd(t.actual_usd)}</td>
                        <td className="p-2 whitespace-nowrap">{usd(t.estimated_usd)}</td>
                        <td className="p-2 whitespace-nowrap">{usd(t.legacy_usd)}</td>
                        <td className="p-2 whitespace-nowrap">{t.unknown_requests}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </TabsContent>
            <TabsContent value="providers">
              <GroupView rows={groups("provider")} label={tx("Provider")} />
            </TabsContent>
            <TabsContent value="models">
              <GroupView rows={groups("model")} label={tx("Model")} />
            </TabsContent>
            <TabsContent value="requests">
              <div className={tableWrap}>
                <table className="w-full text-left text-xs">
                  <caption className="sr-only">
                    {tx("AI budgeted requests; multi-call jobs share one row")}
                  </caption>
                  <thead>
                    <tr>
                      {[
                        "Request / user",
                        "Provider / model",
                        "UTC timestamp",
                        "Status / duration",
                        "Input / output",
                        "Cost / basis",
                      ].map((h) => (
                        <th key={h} className="p-2">
                          {tl(h)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {r.rows.map((row) => (
                      <tr key={row.id} className="border-t border-border">
                        <td className="max-w-48 break-all p-2">
                          {row.id}
                          <span className="block text-muted-foreground">
                            {row.user_id ?? tx("Scheduled / system")}
                          </span>
                          {row.provider_request_ids.map((id) => (
                            <span key={id} className="block text-muted-foreground">
                              {id}
                            </span>
                          ))}
                        </td>
                        <td className="max-w-48 break-words p-2">
                          {row.provider ?? tx("Unknown")}
                          <span className="block">{row.model ?? tx("Unknown")}</span>
                        </td>
                        <td className="p-2">{row.started_at.slice(0, 19).replace("T", " ")}</td>
                        <td className="p-2">
                          {row.status}
                          <span className="block">
                            {row.latency_ms == null ? tx("Unknown") : `${row.latency_ms} ms`}
                          </span>
                        </td>
                        <td className="p-2">
                          {row.tokens_in ?? tx("Unknown")} / {row.tokens_out ?? tx("Unknown")}
                          <span className="block">
                            {tx("Total:")}{" "}
                            {row.tokens_in == null || row.tokens_out == null
                              ? tx("Unknown")
                              : row.tokens_in + row.tokens_out}
                          </span>
                          {row.tokens_estimated && (
                            <span className="block">{tx("Estimated tokens")}</span>
                          )}
                        </td>
                        <td className="p-2">
                          {usd(row.cost_usd)}
                          <span className="block">{row.cost_basis}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-4 flex items-center justify-between">
                <span className="text-xs text-muted-foreground">
                  {r.summary.requests
                    ? tx("{v}–{v2} of {requests}", {
                        v: offset + 1,
                        v2: offset + r.rows.length,
                        requests: r.summary.requests,
                      })
                    : "0 requests"}
                </span>
                <div className="flex gap-2">
                  <Button
                    aria-label={tx("Previous requests")}
                    size="icon"
                    variant="outline"
                    disabled={!offset}
                    onClick={() => setOffset(Math.max(0, offset - 50))}
                  >
                    <ChevronLeft />
                  </Button>
                  <Button
                    aria-label={tx("Next requests")}
                    size="icon"
                    variant="outline"
                    disabled={offset + 50 >= r.summary.requests || offset >= 10000}
                    onClick={() => setOffset(offset + 50)}
                  >
                    <ChevronRight />
                  </Button>
                </div>
              </div>
            </TabsContent>
            {!reportOnly && (
              <TabsContent value="pricing">
                <SettingsSubheading>
                  {tx("Current organization budget · this month")}
                </SettingsSubheading>
                <dl className="mt-3 grid grid-cols-2 gap-4 lg:grid-cols-4">
                  {[
                    ["Monthly limit", r.budget.limit_usd > 0 ? usd(r.budget.limit_usd) : "Off"],
                    ["Settled consumption", usd(r.budget.settled_usd)],
                    ["Pending reservations", usd(r.budget.pending_usd)],
                    [
                      "Remaining known budget",
                      r.budget.limit_usd > 0 ? usd(remainingBudget(r.budget)) : "No dollar limit",
                    ],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-xs text-muted-foreground">{tl(k ?? "")}</dt>
                      <dd className="mt-1 font-medium">{tl(v ?? "")}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-3 text-xs text-muted-foreground">
                  {tx("Requests: {daily_requests}/{daily_limit} today ·", {
                    daily_requests: r.budget.daily_requests,
                    daily_limit: r.budget.daily_limit,
                  })}{" "}
                  {tx("{monthly_requests}/{monthly_limit} this month ·", {
                    monthly_requests: r.budget.monthly_requests,
                    monthly_limit: r.budget.monthly_limit,
                  })}{" "}
                  {tx("{unknown_requests} settled requests with unknown cost.", {
                    unknown_requests: r.budget.unknown_requests,
                  })}
                </p>
                {spendWarnings(r.budget).map((t) => (
                  <p role="alert" key={t} className="mt-2 text-sm text-destructive">
                    {tx("Monthly committed spending reached the {t}% warning threshold.", { t })}
                  </p>
                ))}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setBusy(true);
                    void saveThresholds({
                      data: {
                        thresholds: (thresholds || r.budget.thresholds.join(","))
                          .split(",")
                          .map(Number),
                      },
                    })
                      .then(() => qc.invalidateQueries({ queryKey: ["ai-cost-report"] }))
                      .then(() => toast.success(tx("Warnings saved.")))
                      .catch((e) => toast.error(e.message))
                      .finally(() => setBusy(false));
                  }}
                  className="mt-5"
                >
                  <SettingRow
                    label={tx("Warning thresholds (%)")}
                    hint={tx("Comma-separated percentages of the monthly limit.")}
                    htmlFor="ai-cost-thresholds"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        id="ai-cost-thresholds"
                        aria-label={tx("Warning thresholds (%)")}
                        value={thresholds}
                        placeholder={r.budget.thresholds.join(", ")}
                        onChange={(e) => setThresholds(e.target.value)}
                        className={field}
                      />
                      <Button type="submit" variant="outline" disabled={busy}>
                        <Save size={16} />
                        {tx("Save warnings")}
                      </Button>
                    </div>
                  </SettingRow>
                </form>
                <SettingsSubheading>
                  {tx("Versioned model pricing · USD per million tokens")}
                </SettingsSubheading>
                {pricing.error && (
                  <p role="alert" className="mt-2 text-destructive">
                    {pricing.error.message}
                  </p>
                )}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void save();
                  }}
                  className="mt-3 divide-y divide-border"
                >
                  {(
                    [
                      ["model", "Model"],
                      ["input", "Input USD / million"],
                      ["output", "Output USD / million"],
                      ["effective", "Effective date & time (local)"],
                      ["reason", "Reason"],
                    ] as const
                  ).map(([k, label]) => (
                    <SettingRow key={k} label={tl(label)} htmlFor={`ai-price-${k}`} wide>
                      <input
                        id={`ai-price-${k}`}
                        className={field}
                        required={k !== "effective"}
                        type={
                          k === "input" || k === "output"
                            ? "number"
                            : k === "effective"
                              ? "datetime-local"
                              : "text"
                        }
                        min={k === "input" || k === "output" ? 0 : undefined}
                        max={k === "input" || k === "output" ? 1000 : undefined}
                        step={k === "input" || k === "output" ? "0.000001" : undefined}
                        value={price[k]}
                        onChange={(e) => setPrice((p) => ({ ...p, [k]: e.target.value }))}
                      />
                    </SettingRow>
                  ))}
                  <div className="flex justify-end pt-3">
                    <Button type="submit" disabled={busy}>
                      <Save size={16} />
                      {tx("Save pricing version")}
                    </Button>
                  </div>
                </form>
                <div className={`mt-5 ${tableWrap}`}>
                  <table className="w-full text-left text-xs">
                    <caption className="text-left pb-2 text-muted-foreground">
                      {tx(
                        "Latest 200 pricing revisions · existing reservations retain their admission prices",
                      )}
                    </caption>
                    <thead>
                      <tr>
                        {["Model", "Input price", "Output price", "Effective UTC", "Reason"].map(
                          (h) => (
                            <th className="p-2" key={h}>
                              {tl(h)}
                            </th>
                          ),
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {pricing.data?.versions.map((v) => (
                        <tr key={v.id} className="border-t border-border">
                          <td className="p-2 break-all">{v.model}</td>
                          <td className="p-2 whitespace-nowrap">{usd(v.input_usd_per_mtok)}</td>
                          <td className="p-2 whitespace-nowrap">{usd(v.output_usd_per_mtok)}</td>
                          <td className="p-2 whitespace-nowrap">{v.effective_at?.slice(0, 19)}</td>
                          <td className="max-w-64 break-words p-2">{v.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {pricing.data && pricing.data.versions.length === 0 && (
                  <p className="mt-3 text-sm text-muted-foreground">
                    {tx("No pricing revisions recorded yet.")}
                  </p>
                )}
                <details className="mt-4">
                  <summary className="cursor-pointer text-sm">
                    {tx("Existing unversioned pricing")}
                  </summary>
                  <ul className="mt-2 text-xs">
                    {pricing.data?.current.map((p) => (
                      <li key={p.model} className="py-1 break-words">
                        {tx("{model} · input {v} · output", {
                          model: p.model,
                          v: usd(p.input_usd_per_mtok),
                        })}{" "}
                        {usd(p.output_usd_per_mtok)}
                      </li>
                    ))}
                  </ul>
                </details>
              </TabsContent>
            )}
          </Tabs>
        </>
      )}
    </SettingsCard>
  );
}
function GroupView({ rows, label }: { rows: CostGroup[]; label: string }) {
  const { tl, tx } = useI18n();
  return (
    <>
      <div className="h-64 min-w-0 w-full pt-4">
        <Suspense fallback={chartFallback}>
          <CostGroupChart rows={rows} />
        </Suspense>
      </div>
      <div className={tableWrap}>
        <table className="mt-4 w-full text-left text-xs">
          <caption className="sr-only">
            {tx("Cost and tokens per {v}", { v: label.toLowerCase() })}
          </caption>
          <thead>
            <tr>
              {[
                label,
                "Requests",
                "Input / output tokens",
                "Actual",
                "Estimated",
                "Legacy",
                "Unknown",
              ].map((h) => (
                <th className="p-2" key={h}>
                  {tl(h)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((g) => (
              <tr key={g.label} className="border-t border-border">
                <td className="max-w-64 break-words p-2">{tl(g.label)}</td>
                <td className="p-2 whitespace-nowrap">{g.requests}</td>
                <td className="p-2 whitespace-nowrap">
                  {g.input_tokens} / {g.output_tokens}
                </td>
                <td className="p-2 whitespace-nowrap">{usd(g.actual_usd)}</td>
                <td className="p-2 whitespace-nowrap">{usd(g.estimated_usd)}</td>
                <td className="p-2 whitespace-nowrap">{usd(g.legacy_usd)}</td>
                <td className="p-2 whitespace-nowrap">{g.unknown_requests}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
