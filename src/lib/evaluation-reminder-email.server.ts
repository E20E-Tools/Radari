import type { SupabaseClient } from "@supabase/supabase-js";
import { typedRpc } from "./typed-rpc";
import { emailConfigured, sendEmail } from "./email-sender.server";
import { riyadhDate } from "./evaluation-reminder";
import { siteUrl } from "@/lib/site-url";
export async function sendEvaluationEmails(db: SupabaseClient) {
  if (!emailConfigured()) return { skipped: "not_configured" };
  const { data, error } = await typedRpc(db, "evaluation_reminder_email_claim");
  if (error) throw new Error("email_claim_failed");
  const rows = data as unknown as Array<{
    userId: string;
    email: string;
    items: Array<{ id: string; name: string }>;
  }>;
  let sent = 0;
  for (const row of rows) {
    const text = [
      "Monthly technology evaluation reminder",
      "",
      ...row.items.map((i) => `${i.name}: ${siteUrl()}/tech/${encodeURIComponent(i.id)}`),
      "",
      `Mark reviewed: ${siteUrl()}/reviews`,
      "You opted into email notifications. Turn them off in Notifications & preferences.",
    ]
      .join("\n")
      .slice(0, 20000);
    const result = await sendEmail({
      to: [row.email],
      subject: "Technology Radar — monthly evaluation",
      text,
    });
    const saved = await db
      .from("evaluation_reminder_email_sends")
      .update({ code: result.code })
      .eq("user_id", row.userId)
      .eq("month", riyadhDate(new Date()).slice(0, 7));
    if (saved.error) throw new Error("email_result_failed");
    if (result.ok) sent++;
  }
  return { sent, claimed: rows.length };
}
