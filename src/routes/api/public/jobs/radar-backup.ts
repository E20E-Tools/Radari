import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/** Weekly radar snapshot (keeps the newest 8). Runs only when scheduled and switched on. */
export const Route = createFileRoute("/api/public/jobs/radar-backup")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const failure = await authenticateCronRequest(request);
        if (failure) return failure;
        const { withJobMonitoring } = await import("@/lib/error-monitoring.server");
        return withJobMonitoring("radar-backup", async () => {
          const { jobFeatureAllowed } = await import("@/lib/features.server");
          if (!(await jobFeatureAllowed("scheduled_backup")))
            return Response.json({ success: true, skipped: "feature_disabled" });
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data, error } = await supabaseAdmin.rpc("radar_scheduled_backup");
          if (error)
            return Response.json({ success: false, error: "backup_failed" }, { status: 500 });
          return Response.json({ success: true, snapshot: data });
        });
      },
    },
  },
});
