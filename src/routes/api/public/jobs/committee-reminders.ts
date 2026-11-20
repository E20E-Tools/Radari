import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Governance V2: reports what needs a reminder (overdue actions, expiring conditions and exceptions,
// impact reviews due, circulations closing). It sends nothing: notices stay held until an admin
// releases them in the committee settings and the owner approves turning on the schedule.
export const Route = createFileRoute("/api/public/jobs/committee-reminders")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const failure = await authenticateCronRequest(request);
        if (failure) return failure;
        const { withJobMonitoring } = await import("@/lib/error-monitoring.server");
        return withJobMonitoring("committee-reminders", async () => {
          const { jobFeatureAllowed } = await import("@/lib/features.server");
          if (!(await jobFeatureAllowed("governance_committee")))
            return Response.json({ success: true, skipped: "feature_disabled" });
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data, error } = await supabaseAdmin.rpc("gov_reminder_counts");
          if (error) {
            console.error("gov_reminder_counts failed", error.code ?? "db_error");
            return Response.json({ success: false, code: "db_error" }, { status: 500 });
          }
          return Response.json({ success: true, sent: 0, counts: data });
        });
      },
    },
  },
});
