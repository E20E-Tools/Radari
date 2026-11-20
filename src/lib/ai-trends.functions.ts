import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { isActiveAdminCaller } from "./admin-guard";
import { parseTrendsState } from "./ai-trends";
import type { SupabaseClient } from "@supabase/supabase-js";

export const getAiTrends = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_trends")])
  .handler(async ({ context }) => {
    const db: SupabaseClient = context.supabase;
    const { data, error } = await db.rpc("ai_trends_read");
    if (error?.code === "PGRST202" || error?.code === "42883")
      return { installed: false as const, state: null };
    if (error) throw new Error("Unable to load AI trends.");
    const state = parseTrendsState(data);
    if (!state) throw new Error("AI trends returned invalid data.");
    return { installed: true as const, state };
  });

export const refreshAiTrendsNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_trends")])
  .inputValidator((input: unknown) =>
    z.object({ requestId: z.string().regex(/^trends-[\w-]{8,70}$/) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    if (!(await isActiveAdminCaller(context, "ai_trends")))
      return {
        ok: false as const,
        code: "forbidden",
        error: "Only active administrators can refresh AI trends.",
      };
    const { requireAiAccount } = await import("./ai-protection.server");
    const denied = await requireAiAccount(context.supabase, context.userId);
    if (denied) return { ok: false as const, code: "account_required", error: denied.error };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { runTrendsRefresh } = await import("./ai-trends.server");
    return runTrendsRefresh(supabaseAdmin, {
      userId: context.userId,
      requestId: data.requestId,
      scheduled: false,
    });
  });
