import { requireAuthRate } from "./auth-rate.server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  CAN_EDIT_ITEMS_RPC,
  type ActionItem,
  type AgendaItem,
  type Cadence,
  type CommitteeMeeting,
  type CommitteeMember,
  type MeetingDetail,
  type MemberRole,
} from "./committee";
import { meetingCounts, type MeetingSummary } from "./committee-flow";
import { committeeAttention } from "./committee-followup";
import { parseRules, type CommitteeRules } from "./committee-rules";
import type { UnappliedDecision } from "./committee-decisions.functions";
import {
  rpc,
  fail,
  call,
  requireCommittee,
  base,
  uuid,
  ok,
  type Row,
  str,
  strOrNull,
  mapMember,
  mapMeeting,
  mapAction,
  loadRules,
  loadMeetingDetail,
} from "./committee-shared.server";

export interface BoardAction extends ActionItem {
  meetingId: string;
  meetingTitle: string;
  meetsAt: string;
  meetingStatus: CommitteeMeeting["status"];
}

export interface CommitteeHome {
  allowed: boolean;
  canEdit: boolean;
  cadence: Cadence;
  quorum: number;
  rules: CommitteeRules;
  me: { memberId: string | null; role: MemberRole | null };
  members: CommitteeMember[];
  meetings: MeetingSummary[];
  actions: BoardAction[];
  unapplied: UnappliedDecision[];
}

/** Everything the committee section's overview, meetings, follow-ups and members pages show. */
export const getCommitteeHome = createServerFn({ method: "GET" })
  .middleware([...base])
  .handler(async ({ context }): Promise<CommitteeHome> => {
    const allowed = Boolean((await rpc(context, "committee_access")).data);
    const empty: CommitteeHome = {
      allowed: false,
      canEdit: false,
      cadence: "quarterly",
      quorum: 0,
      rules: parseRules(null),
      me: { memberId: null, role: null },
      members: [],
      meetings: [],
      actions: [],
      unapplied: [],
    };
    if (!allowed) return empty;
    const db = context.supabase;
    const [canEdit, rules, m, mt, ag, ac, me] = await Promise.all([
      call<typeof CAN_EDIT_ITEMS_RPC.fn, boolean>(
        context,
        CAN_EDIT_ITEMS_RPC.fn,
        CAN_EDIT_ITEMS_RPC.args(context.userId),
      ),
      loadRules(context),
      db.from("committee_members").select("*").order("full_name"),
      db.from("committee_meetings").select("*").order("meets_at", { ascending: false }),
      db
        .from("committee_agenda_items")
        .select(
          "id,meeting_id,title,item_id,proposal,outcome,decision,from_ring,to_ring,target_quadrant,decided_at,applied_at",
        ),
      db
        .from("committee_actions")
        .select("*")
        .order("due_date", { ascending: true, nullsFirst: false }),
      db.auth.getUser(),
    ]);
    const err = m.error ?? mt.error ?? ag.error ?? ac.error;
    if (err) fail(err.message);
    const members = (m.data ?? []).map((r) => mapMember(r as Row));
    const email = me.data.user?.email?.toLowerCase() ?? "";
    // The linked account identifies "me"; the email match remains for members not linked yet.
    const mine =
      members.find((x) => x.active && x.userId === context.userId) ??
      (email
        ? members.find((x) => x.active && x.email && x.email.toLowerCase() === email)
        : undefined);
    const agenda = (ag.data ?? []) as Row[];
    const meetingsById = new Map(
      (mt.data ?? []).map((r) => [str((r as Row)["id"]), mapMeeting(r as Row)]),
    );
    return {
      allowed: true,
      canEdit: Boolean(canEdit),
      cadence: rules.cadence,
      quorum: rules.required,
      rules,
      me: { memberId: mine?.id ?? null, role: mine?.role ?? null },
      members,
      meetings: (mt.data ?? []).map((r) => {
        const meeting = mapMeeting(r as Row);
        const rows = agenda
          .filter((a) => a["meeting_id"] === meeting.id)
          .map((a) => ({
            proposal: (a["proposal"] ?? null) as AgendaItem["proposal"],
            outcome: (a["outcome"] ?? null) as AgendaItem["outcome"],
            decision: (a["decision"] ?? null) as AgendaItem["decision"],
            appliedAt: strOrNull(a["applied_at"]),
          }));
        return { ...meeting, counts: meetingCounts(rows) };
      }),
      actions: (ac.data ?? []).map((r) => {
        const row = r as Row;
        const mm = meetingsById.get(str(row["meeting_id"]));
        return {
          ...mapAction(row),
          meetingId: str(row["meeting_id"]),
          meetingTitle: mm?.title ?? "",
          meetsAt: mm?.meetsAt ?? "",
          meetingStatus: mm?.status ?? "draft",
        };
      }),
      unapplied: agenda
        .filter(
          (a) =>
            a["outcome"] === "approved" &&
            ["add", "move", "remove"].includes(str(a["decision"])) &&
            a["applied_at"] == null,
        )
        .map((a) => ({
          id: str(a["id"]),
          title: str(a["title"]),
          meetingId: str(a["meeting_id"]),
          meetingTitle: meetingsById.get(str(a["meeting_id"]))?.title ?? "",
          itemId: strOrNull(a["item_id"]),
          outcome: (a["outcome"] ?? null) as AgendaItem["outcome"],
          decision: (a["decision"] ?? null) as AgendaItem["decision"],
          fromRing: strOrNull(a["from_ring"]),
          toRing: strOrNull(a["to_ring"]),
          targetQuadrant: strOrNull(a["target_quadrant"]),
          decidedAt: strOrNull(a["decided_at"]),
          appliedAt: null,
        })),
    };
  });

/** Admin attention: approved radar changes unapplied for more than 7 days and overdue follow-ups. */
export const getCommitteeAttention = createServerFn({ method: "GET" })
  .middleware([...base])
  .handler(async ({ context }) => {
    await requireCommittee(context);
    const db = context.supabase;
    const [ag, ac] = await Promise.all([
      db
        .from("committee_agenda_items")
        .select("id,outcome,decision,applied_at,decided_at")
        .eq("outcome", "approved")
        .is("applied_at", null),
      db.from("committee_actions").select("status,due_date").neq("status", "done"),
    ]);
    if (ag.error ?? ac.error) fail((ag.error ?? ac.error)?.message);
    return committeeAttention(
      ((ag.data ?? []) as Row[]).map((r) => ({
        id: str(r["id"]),
        outcome: (r["outcome"] ?? null) as AgendaItem["outcome"],
        decision: (r["decision"] ?? null) as AgendaItem["decision"],
        appliedAt: strOrNull(r["applied_at"]),
        decidedAt: strOrNull(r["decided_at"]),
      })),
      ((ac.data ?? []) as Row[]).map((r) => ({
        status: (str(r["status"]) || "open") as ActionItem["status"],
        dueDate: strOrNull(r["due_date"]),
      })),
    );
  });

export const getCommitteeMeeting = createServerFn({ method: "GET" })
  .middleware([...base])
  .inputValidator((d: unknown) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }): Promise<MeetingDetail> => {
    await requireCommittee(context);
    return loadMeetingDetail(context, data.id);
  });

export const createCommitteeMeeting = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z
      .object({
        title: z.string().trim().min(1).max(200),
        meetsAt: z.string().datetime({ offset: true }),
        location: z.string().trim().max(300),
        periodLabel: z.string().trim().max(40),
        memberIds: z.array(uuid).max(100),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:createCommitteeMeeting");
    return call<"committee_meeting_create", string>(context, "committee_meeting_create", {
      _title: data.title,
      _meets_at: data.meetsAt,
      _location: data.location,
      _period: data.periodLabel,
      _members: data.memberIds,
    });
  });

/** Details and summary edits of an existing meeting (locked once finalized). */
export const saveCommitteeMeeting = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: uuid,
        title: z.string().trim().min(1).max(200),
        meetsAt: z.string().datetime({ offset: true }),
        location: z.string().trim().max(300),
        periodLabel: z.string().trim().max(40),
        summary: z.string().max(4000),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:saveCommitteeMeeting");
    return call<"committee_meeting_save", string>(context, "committee_meeting_save", {
      _id: data.id,
      _title: data.title,
      _meets_at: data.meetsAt,
      _location: data.location,
      _period: data.periodLabel,
      _summary: data.summary,
    });
  });

export const advanceCommitteeMeeting = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z.object({ id: uuid, to: z.enum(["draft", "review", "held", "finalized"]) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:advanceCommitteeMeeting");
    await call(context, "committee_meeting_advance", { _id: data.id, _to: data.to });
    return ok;
  });

export const deleteCommitteeMeeting = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:deleteCommitteeMeeting");
    await call(context, "committee_meeting_delete", { _id: data.id });
    return ok;
  });

export const markCommitteeAttendance = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z
      .object({
        meetingId: uuid,
        memberId: uuid,
        status: z.enum(["invited", "present", "absent", "apologised"]).nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:markCommitteeAttendance");
    await call(context, "committee_attendance_mark", {
      _meeting: data.meetingId,
      _member: data.memberId,
      _status: data.status,
    });
    return ok;
  });

// ---- Agenda

/** Pre-read pack lead time and minutes per agenda item (managers; audited in the DB). */
export const saveCommitteeMeetingPrefs = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z
      .object({
        packDays: z.number().int().min(0).max(30),
        minutesPerItem: z.number().int().min(1).max(120),
      })
      .strict()
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:saveCommitteeMeetingPrefs");
    await call(context, "committee_meeting_prefs_save", {
      _pack_days: data.packDays,
      _minutes_per_item: data.minutesPerItem,
    });
    return loadRules(context);
  });
