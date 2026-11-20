import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/** Scheduled delivery of queued ring-move notifications to Slack / Teams. */
export const Route = createFileRoute("/api/public/jobs/team-webhooks")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;
        const { withJobMonitoring } = await import("@/lib/error-monitoring.server");
        return withJobMonitoring("team-webhooks", async () => {
          const { jobFeatureAllowed } = await import("@/lib/features.server");
          if (!(await jobFeatureAllowed("webhooks")))
            return Response.json({ success: true, skipped: "feature_disabled" });
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { flushTeamWebhooks } = await import("@/lib/team-webhooks.server");
          return Response.json({
            success: true,
            processed: await flushTeamWebhooks(supabaseAdmin),
          });
        });
      },
    },
  },
});
