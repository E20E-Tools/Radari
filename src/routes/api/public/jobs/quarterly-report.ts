import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/**
 * Quarterly management report email (PDF attached) for the quarter that just ended, to the
 * recipients an admin chose. Sends nothing unless an external schedule calls it, "Reports &
 * activity" is on, the schedule switch (staged quarterly_report_schedule, OFF by default) is on and
 * email is set up. Delivery goes through the central sender and its recipient policy; at most once
 * per quarter. No AI section: a scheduled run never calls an AI provider.
 */
export const Route = createFileRoute("/api/public/jobs/quarterly-report")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const failure = await authenticateCronRequest(request);
        if (failure) return failure;
        const { withJobMonitoring } = await import("@/lib/error-monitoring.server");
        return withJobMonitoring("quarterly-report", async () => {
          const { jobFeatureAllowed } = await import("@/lib/features.server");
          if (!(await jobFeatureAllowed("reports_activity")))
            return Response.json({ success: true, skipped: "feature_disabled" });
          const { emailConfigured, sendEmail } = await import("@/lib/email-sender.server");
          if (!emailConfigured())
            return Response.json({ success: true, skipped: "email_not_configured" });
          const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
          const { data: list, error } = await db.rpc(
            "quarterly_report_schedule_recipients" as never,
          );
          if (error)
            return Response.json({
              success: true,
              skipped:
                error.code === "PGRST202" || error.code === "42883"
                  ? "not_installed"
                  : "schedule_unreadable",
            });
          const to = (Array.isArray(list) ? (list as string[]) : []).filter(Boolean);
          if (!to.length) return Response.json({ success: true, skipped: "schedule_off" });
          const { previousQuarter, quarterlyReportText, reportFileName } =
            await import("@/lib/quarterly-report");
          const period = previousQuarter(new Date());
          const key = `quarterly-report:${period}`;
          // Claim the quarter first so a retried or doubled schedule never sends twice.
          const { data: claimed } = await db
            .from("notification_outbox")
            .insert({
              event_key: key,
              kind: "quarterly_report",
              payload: {},
              processed_at: new Date().toISOString(),
            } as never)
            .select("id");
          if (!claimed?.length) return Response.json({ success: true, skipped: "already_sent" });
          const giveBack = () => db.from("notification_outbox").delete().eq("event_key", key);
          try {
            const { loadQuarterlyReport } = await import("@/lib/quarterly-report.server");
            const { renderQuarterlyReportPdf, pdfBase64 } =
              await import("@/lib/quarterly-report-pdf");
            const report = await loadQuarterlyReport(db, period);
            const mail = quarterlyReportText(report);
            const r = await sendEmail({
              to,
              subject: mail.subject,
              text: mail.text,
              attachments: [
                {
                  filename: reportFileName(report),
                  content: pdfBase64(renderQuarterlyReportPdf(report)),
                },
              ],
            });
            // A failed send gives the quarter back, so the next scheduled run can retry it.
            if (!r.ok) await giveBack();
            return Response.json({ success: r.ok, code: r.code, period, recipients: to.length });
          } catch (e) {
            await giveBack();
            throw e;
          }
        });
      },
    },
  },
});
