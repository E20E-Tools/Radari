import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { assistantRequestSchema } from "./assistant-request";

export const askAssistant = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_assistant")])
  .inputValidator((d: unknown) => assistantRequestSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { runAssistant } = await import("./assistant-run.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    // Stop/unmount on the client aborts the request; propagate so usage settles as cancelled.
    return runAssistant(data, context, { signal: getRequest()?.signal });
  });

/** The signed-in user rates one of their own assistant answers (thumbs up/down). */
export const rateAnswer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_assistant")])
  .inputValidator((d: unknown) =>
    z.object({ logId: z.string().uuid(), rating: z.union([z.literal(1), z.literal(-1)]) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { requireAuthRate } = await import("./auth-rate.server");
    await requireAuthRate(context.userId, "assistant:rateAnswer");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("assistant_logs")
      .update({ rating: data.rating })
      .eq("id", data.logId)
      .eq("user_id", context.userId);
    return { ok: !error };
  });
