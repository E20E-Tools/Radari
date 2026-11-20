import { typedRpc } from "./typed-rpc";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertActiveAdmin } from "./admin-guard";
import { featureGuard } from "./features.functions";
import {
  costFilters,
  priceInput,
  thresholdsInput,
  costCsv,
  type CostReport,
  type Prices,
} from "./ai-cost";

const base = [requireSupabaseAuth, featureGuard("ai")] as const;
export const getAiCostReport = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) => costFilters.parse(d))
  .handler(async ({ data: d, context }): Promise<CostReport> => {
    await assertActiveAdmin(context, "ai_cost_analytics");
    const { data, error } = await typedRpc(context.supabase, "ai_cost_report", {
      _from: d.from,
      _to: d.to,
      ...(d.provider ? { _provider: d.provider } : {}),
      ...(d.model ? { _model: d.model } : {}),
      ...(d.userId ? { _user: d.userId } : {}),
      ...(d.status ? { _status: d.status } : {}),
      _grain: d.grain,
      _limit: d.limit,
      _offset: d.offset,
    });
    if (error) throw new Error("Unable to read AI cost analytics.");
    return data as unknown as CostReport;
  });
export const getAiPrices = createServerFn({ method: "GET" })
  .middleware([...base])
  .handler(async ({ context }): Promise<Prices> => {
    await assertActiveAdmin(context, "ai_pricing");
    const { data, error } = await typedRpc(context.supabase, "ai_prices_list");
    if (error) throw new Error("Unable to read model pricing.");
    return data as unknown as Prices;
  });
export const saveAiPrice = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) => priceInput.parse(d))
  .handler(async ({ data: d, context }) => {
    await assertActiveAdmin(context, "ai_pricing");
    const { error } = await typedRpc(context.supabase, "ai_price_save", {
      _model: d.model,
      _input: d.input,
      _output: d.output,
      _effective: d.effective,
      _reason: d.reason,
    });
    if (error) throw new Error("Pricing was not saved. Check the values and effective date.");
    return { ok: true };
  });
export const saveAiCostThresholds = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) => thresholdsInput.parse(d))
  .handler(async ({ data, context }) => {
    await assertActiveAdmin(context, "ai_budget_warnings");
    const { error } = await typedRpc(context.supabase, "ai_cost_thresholds_set", {
      _thresholds: data.thresholds,
    });
    if (error) throw new Error("Warning thresholds were not saved.");
    return { ok: true };
  });
export const exportAiCosts = createServerFn({ method: "POST" })
  .middleware([...base, featureGuard("reports_activity")])
  .inputValidator((d: unknown) => costFilters.parse(d))
  .handler(async ({ data: d, context }) => {
    await assertActiveAdmin(context, "ai_cost_export");
    const { data, error } = await typedRpc(context.supabase, "ai_cost_report", {
      _from: d.from,
      _to: d.to,
      ...(d.provider ? { _provider: d.provider } : {}),
      ...(d.model ? { _model: d.model } : {}),
      ...(d.userId ? { _user: d.userId } : {}),
      ...(d.status ? { _status: d.status } : {}),
      _grain: d.grain,
      _limit: 1,
      _offset: 0,
    });
    if (error) throw new Error("Unable to export AI costs.");
    const report = data as unknown as CostReport;
    if (report.groups_truncated)
      throw new Error("Narrow your filters before exporting all groups.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const audit = await typedRpc(supabaseAdmin, "audit_record", {
      _actor: context.userId,
      _action: "ai.cost_export",
      _target: "ai_usage",
      _outcome: "success",
    });
    if (audit.error) throw new Error("Unable to record the export.");
    return { csv: costCsv(report) };
  });
