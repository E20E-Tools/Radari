import { featureGuard } from "./features.functions";
import { isActiveAdminCaller } from "./admin-guard";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { normalizeItem } from "@/lib/assistant-context";
import { parseInsight, type Insight } from "@/lib/ai-insights";

const reqId = z
  .string()
  .min(8)
  .max(80)
  .regex(/^[\w-]+$/);

/** Any signed-in role holder asks the AI for an overview of one technology. Nothing is stored or changed on the radar. */
export const requestTechInsight = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_insights")])
  .inputValidator((d: unknown) =>
    z
      .object({
        itemId: z.string().min(1).max(120),
        lang: z
          .enum(["en", "ar"])
          .transform(() => "en" as const) /* English-only; old tabs may still send "ar" */,
        requestId: reqId,
      })
      .parse(d),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<{ ok: true; insight: Insight } | { ok: false; error: string }> => {
      const { requireAiAccount } = await import("@/lib/ai-protection.server");
      const accountFailure = await requireAiAccount(context.supabase, context.userId);
      if (accountFailure) return accountFailure;
      // Only the sanitized public projection is sent to the model.
      const { data: row } = await context.supabase
        .from("radar_items_public")
        .select("id, data")
        .eq("id", data.itemId)
        .maybeSingle();
      const target = row ? normalizeItem(row.id, row.data as never) : null;
      if (!target) return { ok: false, error: "Technology not found." };
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { runProviderText } = await import("@/lib/ai-run.server");
      const { insightPrompt } = await import("@/lib/ai-insights");
      const r = await runProviderText({
        supabaseAdmin,
        userId: context.userId,
        requestKey: data.requestId,
        system: insightPrompt(target),
        user: "Write the analysis now.",
      });
      if (!r.ok) return { ok: false, error: r.error };
      const insight = parseInsight(r.text);
      if (!insight)
        return {
          ok: false,
          error: "The model did not return a valid answer.",
        };
      return { ok: true, insight };
    },
  );

/** Admins run the monthly scan now (adds fresh drafts for this month). */
export const runMonthlyReviewNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_monthly_review")])
  .inputValidator((d: unknown) => z.object({ requestId: reqId }).parse(d))
  .handler(async ({ data, context }) => {
    const isAdmin = await isActiveAdminCaller(context, "ai_monthly_review");
    if (!isAdmin) return { ok: false as const, error: "forbidden" };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { runMonthlyReview } = await import("@/lib/monthly-review.server");
    const res = await runMonthlyReview(supabaseAdmin, {
      userId: context.userId,
      force: true,
      keyPrefix: data.requestId.slice(0, 40),
    });
    return { ok: true as const, ...res };
  });
