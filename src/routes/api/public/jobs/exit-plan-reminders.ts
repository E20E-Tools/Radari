import { createFileRoute } from "@tanstack/react-router";
import type { SupabaseClient } from "@supabase/supabase-js";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Tracked exit plans: weekly in-app reminders to plan owners about overdue or due-this-week steps
// and passed target dates. The database run is service-only, feature-gated, deduped per ISO week
// and sends nothing while the adoption delivery hold (`delivery_released`) is in place. No email.
// A schedule for this route needs separate owner approval (docs/OPEN-ITEMS.md).
export const Route = createFileRoute("/api/public/jobs/exit-plan-reminders")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      // Vercel Cron calls with GET; manual and external schedulers use POST. Both need the cron secret.
      GET: async ({ request }) => run(request),
      POST: async ({ request }) => run(request),
    },
  },
});

async function run(request: Request): Promise<Response> {
  const failure = await authenticateCronRequest(request);
  if (failure) return failure;
  const { withJobMonitoring } = await import("@/lib/error-monitoring.server");
  return withJobMonitoring("exit-plan-reminders", async () => {
    const { jobFeatureAllowed } = await import("@/lib/features.server");
    if (!(await jobFeatureAllowed("exit_plan_tracking")))
      return Response.json({ success: true, skipped: "feature_disabled" });
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin as SupabaseClient).rpc("exit_plan_reminder_run");
    if (error) {
      console.error("exit_plan_reminder_run failed", error.code ?? "db_error");
      return Response.json({ success: false, code: "db_error" }, { status: 500 });
    }
    return Response.json({ success: true, result: data });
  });
}
