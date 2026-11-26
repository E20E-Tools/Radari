import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { handleTrendsJob } from "@/lib/ai-trends-job";

export const Route = createFileRoute("/api/public/jobs/ai-trends")({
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
  return handleTrendsJob(request, {
    authenticate: authenticateCronRequest,
    allowed: async () => {
      const { jobFeatureAllowed } = await import("@/lib/features.server");
      return jobFeatureAllowed("ai_trends");
    },
    refresh: async () => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { runTrendsRefresh } = await import("@/lib/ai-trends.server");
      return runTrendsRefresh(supabaseAdmin, {
        userId: "00000000-0000-0000-0000-000000000000",
        requestId: "scheduled",
        scheduled: true,
      });
    },
  });
}
