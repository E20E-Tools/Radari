import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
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
          // Idempotent in the DB: one outbox event per meeting/date + threshold.
          const { data, error } = await supabaseAdmin.rpc("committee_reminder_run", {});
          if (error) {
            console.error("committee_reminder_run failed", error.code ?? "db_error");
            return Response.json({ success: false, code: "db_error" }, { status: 500 });
          }
          // Pre-read pack emails: nothing is claimed or sent while the committee email hold is on.
          const { sendPackEmails } = await import("@/lib/committee-pack-email.server");
          const packEmails = await sendPackEmails(supabaseAdmin, new URL(request.url).origin);
          return Response.json({ success: true, result: data, packEmails });
        });
      },
    },
  },
});
