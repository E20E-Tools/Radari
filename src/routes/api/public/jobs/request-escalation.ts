import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/** Daily overdue-request reminders (in-app). Runs only when scheduled; also runs when an admin opens Requests. */
export const Route = createFileRoute("/api/public/jobs/request-escalation")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const failure = await authenticateCronRequest(request);
        if (failure) return failure;
        const { withJobMonitoring } = await import("@/lib/error-monitoring.server");
        return withJobMonitoring("request-escalation", async () => {
          const { jobFeatureAllowed } = await import("@/lib/features.server");
          if (!(await jobFeatureAllowed("request_sla")))
            return Response.json({ success: true, skipped: "feature_disabled" });
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data, error } = await supabaseAdmin.rpc("request_escalate_overdue");
          if (error)
            return Response.json({ success: false, error: "escalation_failed" }, { status: 500 });
          return Response.json({ success: true, notified: data });
        });
      },
    },
  },
});
