import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/**
 * Monthly summary email to active administrators. Runs only when scheduled, switched on
 * ("monthly_report_email") and the email provider is set up; sends at most once per month.
 */
export const Route = createFileRoute("/api/public/jobs/monthly-report")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const failure = await authenticateCronRequest(request);
        if (failure) return failure;
        const { withJobMonitoring } = await import("@/lib/error-monitoring.server");
        return withJobMonitoring("monthly-report", async () => {
          const { jobFeatureAllowed } = await import("@/lib/features.server");
          if (!(await jobFeatureAllowed("monthly_report_email")))
            return Response.json({ success: true, skipped: "feature_disabled" });
          const { emailConfigured, sendEmail } = await import("@/lib/email-sender.server");
          if (!emailConfigured())
            return Response.json({ success: true, skipped: "email_not_configured" });
          const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
          const month = new Date().toISOString().slice(0, 7);
          // Claim the month first so a retried or doubled schedule never sends twice.
          const { data: claimed } = await db
            .from("notification_outbox")
            .insert({
              event_key: `monthly-report:${month}`,
              kind: "monthly_report",
              payload: {},
              processed_at: new Date().toISOString(),
            } as never)
            .select("id");
          if (!claimed?.length) return Response.json({ success: true, skipped: "already_sent" });
          const [{ data: items }, { data: cfg }, { data: reqs }, { data: ids }] = await Promise.all(
            [
              db.from("radar_items_public").select("id,data"),
              db.from("radar_config").select("value").eq("key", "categories").maybeSingle(),
              db.from("technology_requests").select("*"),
              db.rpc("active_admin_ids"),
            ],
          );
          const { monthlyReportText } = await import("@/lib/monthly-report");
          const mail = monthlyReportText(
            ((items ?? []) as { id: string; data: Record<string, unknown> }[]).map(
              (r) => ({ ...r.data, id: r.id }) as never,
            ),
            (Array.isArray(cfg?.value) ? cfg.value : []) as never,
            (reqs ?? []) as never,
            month,
          );
          const to = (
            await Promise.all(
              ((ids ?? []) as string[]).map(async (id) => {
                const { data } = await db.auth.admin.getUserById(id);
                return data?.user?.email ?? "";
              }),
            )
          ).filter(Boolean);
          if (!to.length) {
            await db
              .from("notification_outbox")
              .delete()
              .eq("event_key", `monthly-report:${month}`);
            return Response.json({ success: true, skipped: "no_recipients" });
          }
          const r = await sendEmail({ to, subject: mail.subject, text: mail.text });
          // A failed send gives the month back, so the next scheduled run can retry it.
          if (!r.ok)
            await db
              .from("notification_outbox")
              .delete()
              .eq("event_key", `monthly-report:${month}`);
          return Response.json({ success: r.ok, code: r.code, recipients: to.length });
        });
      },
    },
  },
});
