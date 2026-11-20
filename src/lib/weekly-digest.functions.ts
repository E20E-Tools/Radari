import { featureGuard } from "./features.functions";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const previewWeeklyDigest = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("weekly_digest")])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.rpc("is_active_admin", {
      _user_id: context.userId,
    });
    if (error || !data) throw new Error("Admins only");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { compileWeeklyDigest } = await import("./weekly-digest.server");
    return compileWeeklyDigest(supabaseAdmin);
  });
export const testWeeklyDigest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("weekly_digest")])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.rpc("is_active_admin", {
      _user_id: context.userId,
    });
    if (error || !data) throw new Error("Admins only");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { sendWeeklyDigest } = await import("./weekly-digest.server");
    return sendWeeklyDigest(supabaseAdmin, context.userId);
  });

/** Whether the "Also email me" option may be shown (secret names only; values never leave the server). */
export const weeklyDigestEmailAvailable = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("weekly_digest")])
  .handler(async () => {
    const { emailConfigured } = await import("./email-sender.server");
    return { available: emailConfigured() };
  });
