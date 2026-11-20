import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { typedRpc, type RpcName, type RpcArgsParam } from "./typed-rpc";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertActiveAdmin } from "./admin-guard";
import { requireFeature } from "./features.server";
import type { UnmetSearchReport } from "./unmet-searches";
import type { FeedbackReport, FeedbackSummaryItem } from "./tech-feedback";

/** Admin reads go through definer functions that re-check admin, MFA and the feature switch. */
const rpc = async <F extends RpcName>(db: SupabaseClient, fn: F, ...args: RpcArgsParam<F>) => {
  const { data, error } = await typedRpc(db, fn, ...args);
  if (error)
    throw new Error(error.message.includes("mfa_required") ? "mfa_required" : "unavailable");
  return data;
};

export const getUnmetSearches = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) =>
    z
      .object({
        days: z.union([z.literal(7), z.literal(30), z.literal(90)]),
        showAll: z.boolean().default(false),
        includeDismissed: z.boolean().default(false),
      })
      .parse(v),
  )
  .handler(async ({ data, context }) => {
    await requireFeature("unmet_searches", context);
    const db = await assertActiveAdmin(context, "unmet_searches");
    return (await rpc(db, "unmet_searches_report", {
      _days: data.days,
      _show_all: data.showAll,
      _include_dismissed: data.includeDismissed,
    })) as unknown as UnmetSearchReport;
  });

const queryInput = (v: unknown) =>
  z
    .object({
      query: z.string().trim().min(1).max(120),
      reason: z.string().trim().max(300).optional(),
    })
    .parse(v);

export const dismissUnmetSearch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(queryInput)
  .handler(async ({ data, context }) => {
    await requireFeature("unmet_searches", context);
    const db = await assertActiveAdmin(context, "unmet_search_dismiss");
    await rpc(db, "unmet_search_dismiss", { _query: data.query, _reason: data.reason || null });
    return { ok: true };
  });

export const restoreUnmetSearch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(queryInput)
  .handler(async ({ data, context }) => {
    await requireFeature("unmet_searches", context);
    const db = await assertActiveAdmin(context, "unmet_search_restore");
    await rpc(db, "unmet_search_restore", { _query: data.query });
    return { ok: true };
  });

export const getFeedbackReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) =>
    z
      .object({ days: z.union([z.literal(7), z.literal(30), z.literal(90), z.literal(365)]) })
      .parse(v),
  )
  .handler(async ({ data, context }) => {
    await requireFeature("tech_feedback", context);
    const db = await assertActiveAdmin(context, "tech_feedback_report");
    return (await rpc(db, "tech_feedback_report", {
      _days: data.days,
    })) as unknown as FeedbackReport;
  });

export const getFeedbackSummaryPreview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireFeature("tech_feedback", context);
    const db = await assertActiveAdmin(context, "tech_feedback_summary_preview");
    return (await rpc(db, "tech_feedback_summary_preview")) as unknown as {
      enabled: boolean;
      deliveryReleased: boolean;
      lastRun: { at: string; result: { month: string; items: number; recipients: number } } | null;
      items: FeedbackSummaryItem[];
    };
  });
