import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Sends queued "Request updates" emails. Not scheduled: the owner adds a schedule only after
 * releasing the live-delivery hold. Nothing is queued while the hold is closed.
 */
export const Route = createFileRoute("/api/public/jobs/request-update-email")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const failure = await authenticateCronRequest(request);
        if (failure) return failure;
        const { withJobMonitoring } = await import("@/lib/error-monitoring.server");
        return withJobMonitoring("request-update-email", async () => {
          const { jobFeatureAllowed } = await import("@/lib/features.server");
          if (!(await jobFeatureAllowed("request_update_email")))
            return Response.json({ skipped: "feature_disabled" });
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { sendRequestUpdateEmails } = await import("@/lib/request-update-email.server");
          const site = (process.env["SITE_URL"] || "https://radar.e20e.tools").replace(/\/$/, "");
          try {
            return Response.json(
              await sendRequestUpdateEmails(supabaseAdmin as SupabaseClient, site),
            );
          } catch {
            return Response.json({ error: "request_email_failed" }, { status: 503 });
          }
        });
      },
    },
  },
});
