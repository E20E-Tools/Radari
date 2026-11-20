/**
 * Pre-read pack emails for the committee reminder job. Claims come from committee_pack_email_claim(), which
 * returns nothing while the committee email hold is on; each claim is one meeting date, sent once, one
 * message per recipient (addresses are never shared), with the calendar invite attached.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { typedRpc } from "./typed-rpc";
import { buildMeetingIcs, icsFileName } from "./committee-ics";
import { packEmailText } from "./committee-pack-email";

interface Claim {
  meeting_id: string;
  title: string;
  meets_at: string;
  location: string | null;
  emails: string[] | null;
}

export async function sendPackEmails(
  admin: SupabaseClient,
  origin: string,
): Promise<{ meetings: number; sent: number; failed: number; skipped?: string }> {
  const { emailConfigured, sendEmail } = await import("./email-sender.server");
  // Claim only when a send is possible, so a missing sender never uses up a meeting's single claim.
  if (!emailConfigured()) return { meetings: 0, sent: 0, failed: 0, skipped: "not_configured" };
  const { data, error } = await typedRpc(admin, "committee_pack_email_claim");
  if (error) {
    console.error("committee_pack_email_claim failed", error.code ?? "db_error");
    return { meetings: 0, sent: 0, failed: 0, skipped: "db_error" };
  }
  const claims = (Array.isArray(data) ? data : []) as Claim[];
  let sent = 0;
  let failed = 0;
  for (const c of claims) {
    const url = `${origin}/committee-pack/${c.meeting_id}`;
    const msg = packEmailText({
      title: c.title,
      meetsAt: c.meets_at,
      location: c.location ?? "",
      url,
    });
    const ics = buildMeetingIcs({
      id: c.meeting_id,
      title: c.title,
      meetsAt: c.meets_at,
      location: c.location ?? "",
      url,
      agenda: [],
      minutesPerItem: 10,
    });
    const content = btoa(String.fromCharCode(...new TextEncoder().encode(ics)));
    for (const to of c.emails ?? []) {
      const res = await sendEmail({
        to: [to],
        subject: msg.subject,
        text: msg.text,
        attachments: [{ filename: icsFileName(c.title), content }],
      });
      if (res.ok) sent += 1;
      else failed += 1;
    }
  }
  return { meetings: claims.length, sent, failed };
}
