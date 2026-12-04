import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { siteUrl } from "@/lib/site-url";

/**
 * Email copies of in-app notifications for people who asked for them, only for topics an admin
 * switched on (Settings → Email). Not scheduled by default: the owner adds a schedule.
 */
export const Route = createFileRoute("/api/public/jobs/notification-email")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const failure = await authenticateCronRequest(request);
        if (failure) return failure;
        const { withJobMonitoring } = await import("@/lib/error-monitoring.server");
        return withJobMonitoring("notification-email", async () => {
          const { jobFeatureAllowed } = await import("@/lib/features.server");
          if (!(await jobFeatureAllowed("follows")))
            return Response.json({ skipped: "feature_disabled" });
          const { emailConfigured, sendEmail } = await import("@/lib/email-sender.server");
          if (!emailConfigured()) return Response.json({ skipped: "not_configured" });
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { notificationEmailText } = await import("@/lib/email-center");
          const { data, error } = await supabaseAdmin.rpc("notification_email_claim", {
            _limit: 25,
          });
          if (error) return Response.json({ error: "claim_failed" }, { status: 503 });
          const rows = (data ?? []) as unknown as {
            id: number;
            user_id: string;
            title: string;
            item_id: string | null;
            request_id: string | null;
            topic: string;
          }[];
          let sent = 0;
          for (const n of rows) {
            const { data: u } = await supabaseAdmin.auth.admin.getUserById(n.user_id);
            const email = u?.user?.email;
            const msg = notificationEmailText({
              title: n.title,
              requestId: n.request_id,
              itemId: n.item_id,
              topic: n.topic,
              site: siteUrl(),
            });
            const r = email
              ? await sendEmail({ to: [email], subject: msg.subject, text: msg.text })
              : { ok: false };
            await supabaseAdmin.rpc("notification_email_done", {
              _id: n.id,
              _ok: r.ok,
            });
            if (r.ok) sent++;
          }
          return Response.json({ claimed: rows.length, sent });
        });
      },
    },
  },
});
