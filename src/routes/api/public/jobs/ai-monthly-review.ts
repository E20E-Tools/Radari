import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/** Monthly scheduled scan: new radar candidates + ring review, stored as AI drafts for human review. */
export const Route = createFileRoute("/api/public/jobs/ai-monthly-review")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;
        const { withJobMonitoring } = await import("@/lib/error-monitoring.server");
        return withJobMonitoring("ai-monthly-review", async () => {
          const { jobFeatureAllowed } = await import("@/lib/features.server");
          if (!(await jobFeatureAllowed("ai_monthly_review")))
            return Response.json({ success: true, skipped: "feature_disabled" });
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { runMonthlyReview, SYSTEM_USER } = await import("@/lib/monthly-review.server");
          const res = await runMonthlyReview(supabaseAdmin, {
            userId: SYSTEM_USER,
            force: false,
            keyPrefix: "cron",
            scheduled: true,
          });
          // Monthly admin email: prepared but inactive until the ai_suggest_email
          // feature switch is enabled and email secrets are configured.
          let email: unknown = { skipped: "feature_disabled" };
          if (await jobFeatureAllowed("ai_suggest_email")) {
            const { sendMonthlySuggestEmail } = await import("@/lib/monthly-review.server");
            email = await sendMonthlySuggestEmail(supabaseAdmin, res.period);
          }
          return Response.json({ success: true, ...res, email });
        });
      },
    },
  },
});
