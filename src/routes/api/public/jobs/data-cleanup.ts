import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/** Retention cleanup (same as Settings → System status → Run cleanup). Runs only when scheduled. */
export const Route = createFileRoute("/api/public/jobs/data-cleanup")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const failure = await authenticateCronRequest(request);
        if (failure) return failure;
        const { withJobMonitoring } = await import("@/lib/error-monitoring.server");
        return withJobMonitoring("data-cleanup", async () => {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data, error } = await supabaseAdmin.rpc("data_cleanup", { _dry_run: false });
          if (error)
            return Response.json({ success: false, error: "cleanup_failed" }, { status: 500 });
          return Response.json({ success: true, result: data });
        });
      },
    },
  },
});
