import { createFileRoute } from "@tanstack/react-router";
import type { SupabaseClient } from "@supabase/supabase-js";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/**
 * Lifecycle data refresh (end of support, advisories, licence watch). Cron-authenticated, behind
 * `lifecycle_data` (off by default) and the database lease; no hosted schedule is created here.
 */
export const Route = createFileRoute("/api/public/jobs/lifecycle-refresh")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      // POST only, like every job: src/server.ts turns Vercel Cron's authenticated GET into POST.
      POST: async ({ request }) => run(request),
    },
  },
});

async function run(request: Request): Promise<Response> {
  const authFailure = await authenticateCronRequest(request);
  if (authFailure) return authFailure;
  const { withJobMonitoring } = await import("@/lib/error-monitoring.server");
  return withJobMonitoring("lifecycle-refresh", async () => {
    const { jobFeatureAllowed } = await import("@/lib/features.server");
    if (!(await jobFeatureAllowed("lifecycle_data")))
      return Response.json({ success: true, skipped: "feature_disabled" });
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { runLifecycleRefresh } = await import("@/lib/lifecycle-job.server");
    return Response.json({
      success: true,
      result: await runLifecycleRefresh(supabaseAdmin as unknown as SupabaseClient),
    });
  });
}
