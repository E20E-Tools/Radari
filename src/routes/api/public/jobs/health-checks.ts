import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Scheduled service health checks (cron-auth). Per-service intervals are enforced in the database,
// so calling this more often than every few minutes does not increase outbound polling.
export const Route = createFileRoute("/api/public/jobs/health-checks")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const failure = await authenticateCronRequest(request);
        if (failure) return failure;
        const { withJobMonitoring } = await import("@/lib/error-monitoring.server");
        return withJobMonitoring("health-checks", async () => {
          const { jobFeatureAllowed } = await import("@/lib/features.server");
          if (!(await jobFeatureAllowed("ops_monitoring")))
            return Response.json({ success: true, skipped: "feature_disabled" });
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { runHealthChecksWithin } = await import("@/lib/health-checks.server");
          // Nitro attaches the Worker lifetime hook to its Request (same as the assistant route).
          const waitUntil = (request as Request & { waitUntil?: (p: Promise<unknown>) => void })
            .waitUntil;
          const r = await runHealthChecksWithin(
            { db: supabaseAdmin, env: process.env as Record<string, string | undefined> },
            { source: "scheduled" },
            waitUntil?.bind(request),
          );
          // Status codes and service keys only — no URLs, keys or provider responses.
          if (r.pending) return Response.json({ success: true, pending: true });
          return Response.json({ success: true, checked: r.checked.length, failures: r.failures });
        });
      },
    },
  },
});
