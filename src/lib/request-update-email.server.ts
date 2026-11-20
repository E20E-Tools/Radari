import type { SupabaseClient } from "@supabase/supabase-js";
import { typedRpc } from "./typed-rpc";
import { emailConfigured, sendEmail } from "./email-sender.server";

/**
 * Opt-in "Request updates" emails. Rows exist only after the owner releases the delivery hold
 * (request_tracking_settings.email_delivery_released) and the feature is on; each request+stage
 * is claimed once (lease) and its result recorded.
 */
export async function sendRequestUpdateEmails(db: SupabaseClient, site: string) {
  if (!emailConfigured()) return { skipped: "not_configured" };
  const { data, error } = await typedRpc(db, "request_update_email_claim", { _limit: 25 });
  if (error) throw new Error("email_claim_failed");
  const rows = (data ?? []) as unknown as Array<{
    requestId: string;
    stageKey: string;
    userId: string;
    email: string;
    title: string;
  }>;
  let sent = 0;
  for (const row of rows) {
    const text = [
      row.title,
      "",
      `Open your request: ${site}/requests/${encodeURIComponent(row.requestId)}`,
      "",
      "You opted into Request updates emails. Turn them off in Notifications & preferences.",
    ]
      .join("\n")
      .slice(0, 5000);
    const result = await sendEmail({
      to: [row.email],
      subject: `Technology Radar — ${row.title}`.slice(0, 200),
      text,
    });
    const saved = await db
      .from("request_update_email_sends" as never)
      .update({ code: result.code } as never)
      .eq("request_id", row.requestId)
      .eq("stage_key", row.stageKey)
      .eq("user_id", row.userId);
    if (saved.error) throw new Error("email_result_failed");
    if (result.ok) sent++;
  }
  return { sent, claimed: rows.length };
}
