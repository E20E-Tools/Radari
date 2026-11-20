import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Monthly admin jobs on the first working day (Asia/Riyadh): the evaluation reminder and the
 * feedback summary. Each has its own feature switch, delivery hold and monthly dedupe, and one
 * never blocks the other.
 */
export const Route = createFileRoute("/api/public/jobs/evaluation-reminder")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const failure = await authenticateCronRequest(request);
        if (failure) return failure;
        const { jobFeatureAllowed } = await import("@/lib/features.server");
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const db = supabaseAdmin as SupabaseClient;
        let feedback: unknown = { skipped: "feature_disabled" };
        if (await jobFeatureAllowed("tech_feedback_summary")) {
          const { data, error } = await db.rpc("tech_feedback_summary_run");
          feedback = error ? { error: "feedback_summary_failed" } : data;
        }
        if (!(await jobFeatureAllowed("evaluation_reminder")))
          return Response.json({ skipped: "feature_disabled", feedback });
        const { data, error } = await db.rpc("evaluation_reminder_run");
        if (error) return Response.json({ error: "reminder_failed", feedback }, { status: 503 });
        const { sendEvaluationEmails } = await import("@/lib/evaluation-reminder-email.server");
        try {
          const email = await sendEvaluationEmails(supabaseAdmin);
          return Response.json({ result: data, email, feedback });
        } catch {
          return Response.json(
            { error: "reminder_email_failed", result: data, feedback },
            { status: 503 },
          );
        }
      },
    },
  },
});
