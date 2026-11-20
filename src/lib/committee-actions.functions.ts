import { requireAuthRate } from "./auth-rate.server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { committeeErrorText, selectRecipients } from "./committee";
import {
  rpc,
  call,
  requireCommittee,
  base,
  uuid,
  nullableUuid,
  day,
  ok,
  loadRules,
  loadMeetingDetail,
} from "./committee-shared.server";

export const upsertCommitteeAction = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: nullableUuid,
        meetingId: uuid,
        agendaItemId: nullableUuid,
        description: z.string().trim().min(1).max(500),
        ownerMemberId: nullableUuid,
        ownerName: z.string().trim().max(120),
        dueDate: day.nullable(),
        status: z.enum(["open", "in_progress", "done"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:upsertCommitteeAction");
    return call<"committee_action_upsert", string>(context, "committee_action_upsert", {
      _id: data.id,
      _meeting: data.meetingId,
      _item: data.agendaItemId,
      _description: data.description,
      _owner_member: data.ownerMemberId,
      _owner_name: data.ownerName,
      _due: data.dueDate,
      _status: data.status,
    });
  });

export const removeCommitteeAction = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:removeCommitteeAction");
    await call(context, "committee_action_remove", { _id: data.id });
    return ok;
  });

/** Status-only change, allowed on finalized minutes too (DB function audits). */
export const setCommitteeActionStatus = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z.object({ id: uuid, status: z.enum(["open", "in_progress", "done"]) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:setCommitteeActionStatus");
    await call(context, "committee_action_set_status", { _id: data.id, _status: data.status });
    return ok;
  });

/** Whether the email secrets exist (names only; values never leave the server). */
export const committeeEmailStatus = createServerFn({ method: "GET" })
  .middleware([...base])
  .handler(async ({ context }) => {
    await requireCommittee(context);
    const rules = await loadRules(context);
    return {
      configured: Boolean(process.env["RESEND_API_KEY"] && process.env["COMMITTEE_FROM_EMAIL"]),
      /** False until the owner releases the live-notification hold for committee email. */
      released: rules.emailReleased,
    };
  });

/** Sends the MoM PDF to the meeting's active members only (recipients resolved in the DB).
 * The PDF is built here from stored meeting data; callers can never supply attachment content. */
export const sendCommitteeMom = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z
      .object({
        meetingId: uuid,
        includeSelf: z.boolean(),
      })
      .strict()
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:sendCommitteeMom");
    await requireCommittee(context);
    const { emailConfigured, sendEmail } = await import("./email-sender.server");
    if (!emailConfigured()) return { ok: false as const, error: "Email not configured" };
    // Held until the owner releases committee email (the DB refuses the send as well).
    if (!(await loadRules(context)).emailReleased)
      return { ok: false as const, error: committeeErrorText("email_held") };
    const detail = await loadMeetingDetail(context, data.meetingId);
    const { data: cfg } = await context.supabase.rpc("radar_config_public");
    const cfgRows = (Array.isArray(cfg) ? cfg : []) as { key: string; value: unknown }[];
    const site = cfgRows.find((r) => r.key === "settings")?.value as
      { title?: unknown } | undefined;
    const { buildMomDocument } = await import("./committee");
    const { momPdfBase64 } = await import("./committee-pdf");
    const pdfBase64 = await momPdfBase64(
      buildMomDocument(
        detail,
        typeof site?.title === "string" && site.title ? site.title : "Technology Radar",
      ),
    );
    const rows = await call<
      "committee_mom_send_begin",
      { email: string; full_name: string; active: boolean }[]
    >(context, "committee_mom_send_begin", { _meeting: data.meetingId });
    const { data: meeting } = await context.supabase
      .from("committee_meetings")
      .select("title,period_label")
      .eq("id", data.meetingId)
      .maybeSingle();
    const { data: me } = await context.supabase.auth.getUser();
    const recipients = selectRecipients(
      // The DB already leaves out sample members and *.invalid addresses; the sender drops them again.
      (rows ?? []).map((r) => ({ email: r.email, fullName: r.full_name, active: r.active })),
      data.includeSelf ? me.user?.email : null,
    );
    const finish = (ok: boolean, code: string) =>
      rpc(context, "committee_mom_send_finish", {
        _meeting: data.meetingId,
        _recipients: ok ? recipients.length : 0,
        _ok: ok,
        _code: code,
      });
    if (!recipients.length) {
      await finish(false, "no_recipients");
      return { ok: false as const, error: "No active members on this meeting's attendance list." };
    }
    const title = `${meeting?.title ?? "Committee meeting"}${meeting?.period_label ? ` (${meeting.period_label})` : ""}`;
    const res = await sendEmail({
      to: recipients.map((r) => r.email),
      subject: `Minutes of Meeting — ${title}`,
      text: `Please find attached the minutes of meeting for ${title}.`,
      attachments: [{ filename: "minutes-of-meeting.pdf", content: pdfBase64 }],
    });
    if (!res.ok) {
      await finish(false, res.code);
      return {
        ok: false as const,
        error: `Email could not be sent${"status" in res && res.status ? ` (HTTP ${res.status})` : ""}.`,
      };
    }
    await finish(true, "ok");
    return { ok: true as const, recipients: recipients.length };
  });
