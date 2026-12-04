import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/** Scheduled technology usage discovery: reads GitHub dependency manifests; never edits the radar. */
export const Route = createFileRoute("/api/public/jobs/usage-discovery")({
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
  return withJobMonitoring("usage-discovery", async () => {
    const { jobFeatureAllowed } = await import("@/lib/features.server");
    if (!(await jobFeatureAllowed("usage_discovery")))
      return Response.json({ success: true, skipped: "feature_disabled" });
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { runUsageDiscovery } = await import("@/lib/usage-discovery.server");
    const { orgs } = await runUsageDiscovery({ db: supabaseAdmin });
    return Response.json({
      success: true,
      orgs: orgs.length,
      scanned: orgs.reduce((n, o) => n + o.scanned, 0),
      incomplete: orgs.filter((o) => o.status !== "complete").length,
    });
  });
}
