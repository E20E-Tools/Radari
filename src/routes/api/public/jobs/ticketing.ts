import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/**
 * Scheduled ticket creation (Jira Cloud / Azure DevOps) for queued committee decisions and moves
 * to Hold, plus a status refresh of recent tickets. Held until the owner releases delivery.
 */
export const Route = createFileRoute("/api/public/jobs/ticketing")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;
        const { withJobMonitoring } = await import("@/lib/error-monitoring.server");
        return withJobMonitoring("ticketing", async () => {
          const { jobFeatureAllowed } = await import("@/lib/features.server");
          if (!(await jobFeatureAllowed("ticketing")))
            return Response.json({ success: true, skipped: "feature_disabled" });
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { flushTickets } = await import("@/lib/ticketing.server");
          return Response.json({ success: true, ...(await flushTickets(supabaseAdmin)) });
        });
      },
    },
  },
});
