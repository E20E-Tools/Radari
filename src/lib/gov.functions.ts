// Governance committee V2 server functions. Reads run as the caller (RLS: managers and members);
// every write is one audited SECURITY DEFINER gov_* function that re-checks permission and rules.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard, requireService } from "./features.functions";
import { requireAuthRate } from "./auth-rate.server";
import { IMPACT_SCHEMA, type ImpactAnalysis, type ToolResult } from "./ai-tools";
import { safeDbMessage } from "./safe-db-error";
import { serviceCheckOutcome } from "./perm-matrix";
import { typedRpc, type RpcArgsParam, type RpcName } from "./typed-rpc";
import {
  govErrorText,
  type GovAccess,
  type GovAction,
  type GovDecision,
  type GovException,
  type GovItem,
  type GovMeeting,
  type GovMember,
  type GovRole,
  type GovSettings,
  type GovTarget,
  type Tally,
  govOpService,
  parseMetrics,
} from "./gov";

type Ctx = { supabase: SupabaseClient; userId: string };
const base = [requireSupabaseAuth, featureGuard("governance_committee")] as const;

const fail = (msg: string | undefined): never => {
  throw new Error(govErrorText(safeDbMessage(msg, "governance")));
};

async function call<F extends RpcName>(ctx: Ctx, fn: F, ...args: RpcArgsParam<F>) {
  const { data, error } = await typedRpc(ctx.supabase, fn, ...args);
  if (error) fail(error.message);
  return data;
}

async function access(ctx: Ctx): Promise<GovAccess> {
  const u = { _u: ctx.userId };
  const [read, manager, run, admin, member, manage] = await Promise.all([
    typedRpc(ctx.supabase, "gov_can_read", u),
    typedRpc(ctx.supabase, "gov_is_manager", u),
    typedRpc(ctx.supabase, "gov_can_run", u),
    typedRpc(ctx.supabase, "is_active_admin", { _user_id: ctx.userId }),
    ctx.supabase
      .from("gov_members")
      .select("id,role")
      .eq("user_id", ctx.userId)
      .eq("active", true)
      .maybeSingle(),
    typedRpc(ctx.supabase, "perm_require_service", { _svc: "committee.manage" }),
  ]);
  // An explicit "No access" on committee.manage leaves member rights only (admins are never denied).
  const manageDenied = serviceCheckOutcome(manage.error) === "denied";
  return {
    allowed: Boolean(read.data),
    manager: Boolean(manager.data) && !manageDenied,
    canRun: Boolean(run.data) && !manageDenied,
    admin: Boolean(admin.data),
    memberId: member.data?.id ?? null,
    role: (member.data?.role as GovRole | undefined) ?? null,
  };
}

async function rows<T>(
  q: PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<T[]> {
  const { data, error } = await q;
  if (error) fail(error.message);
  return (data ?? []) as T[];
}

/** Header link and route guard: whether the caller can open the committee and what they may do. */
export const getGovAccess = createServerFn({ method: "GET" })
  .middleware([...base])
  .handler(async ({ context }) => access(context));

export interface GovBoard {
  access: GovAccess;
  settings: GovSettings | null;
  members: GovMember[];
  items: GovItem[];
  meetings: GovMeeting[];
  decisions: GovDecision[];
  actions: GovAction[];
  exceptions: GovException[];
  targets: GovTarget[];
  technologies: { id: string; name: string; ring: string }[];
}

/** Everything the committee screens show, in one read (small tables; RLS decides visibility). */
export const getGovBoard = createServerFn({ method: "GET" })
  .middleware([...base])
  .handler(async ({ context }): Promise<GovBoard> => {
    const acc = await access(context);
    const empty: GovBoard = {
      access: acc,
      settings: null,
      members: [],
      items: [],
      meetings: [],
      decisions: [],
      actions: [],
      exceptions: [],
      targets: [],
      technologies: [],
    };
    if (!acc.allowed) return empty;
    const db = context.supabase;
    const [settings, members, items, meetings, decisions, actions, exceptions, targets, tech] =
      await Promise.all([
        db.from("gov_settings").select("*").maybeSingle(),
        rows<GovMember>(db.from("gov_members").select("*").order("name")),
        rows<GovItem>(
          db.from("gov_items").select("*").order("submitted_at", { ascending: false }).limit(1000),
        ),
        rows<GovMeeting>(
          db
            .from("gov_meetings")
            .select("*")
            .order("scheduled_at", { ascending: false })
            .limit(200),
        ),
        rows<GovDecision>(
          db
            .from("gov_decisions")
            .select("*")
            .order("decided_at", { ascending: false })
            .limit(1000),
        ),
        rows<GovAction>(
          db
            .from("gov_actions")
            .select("*")
            .order("due_on", { ascending: true, nullsFirst: false })
            .limit(1000),
        ),
        rows<GovException>(db.from("gov_exceptions").select("*").order("expires_on").limit(500)),
        rows<GovTarget>(
          db.from("gov_targets").select("*").order("period", { ascending: false }).limit(200),
        ),
        rows<{ id: string; data: { name?: string; ring?: string } }>(
          db.from("radar_items_public").select("id,data"),
        ),
      ]);
    if (settings.error) fail(settings.error.message);
    return {
      ...empty,
      settings: (settings.data as GovSettings | null) ?? null,
      members,
      items,
      meetings,
      decisions,
      actions,
      exceptions,
      targets,
      technologies: tech
        .map((t) => ({ id: t.id, name: t.data?.name ?? t.id, ring: t.data?.ring ?? "" }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  });

export interface GovMeetingDetail {
  attendance: { member_id: string; status: "present" | "absent" | "excused" }[];
  votes: {
    item_id: string;
    member_id: string;
    vote: "approve" | "reject" | "abstain";
    channel: string;
  }[];
  recusals: { item_id: string; member_id: string; note: string }[];
  tallies: Record<string, Tally>;
  minutes: { body: string; status: "draft" | "approved"; approved_at: string | null } | null;
}

/** One meeting's working record: attendance, votes the caller may see, recusals, live tallies, minutes. */
export const getGovMeeting = createServerFn({ method: "GET" })
  .middleware([...base])
  .validator((d: unknown) =>
    z.object({ id: z.string().uuid(), items: z.array(z.string().uuid()).max(100) }).parse(d),
  )
  .handler(async ({ data, context }): Promise<GovMeetingDetail> => {
    const db = context.supabase;
    const ids = data.items.length ? data.items : ["00000000-0000-0000-0000-000000000000"];
    const [attendance, votes, recusals, minutes, tallies] = await Promise.all([
      rows<GovMeetingDetail["attendance"][number]>(
        db.from("gov_attendance").select("member_id,status").eq("meeting_id", data.id),
      ),
      rows<GovMeetingDetail["votes"][number]>(
        db.from("gov_votes").select("item_id,member_id,vote,channel").in("item_id", ids),
      ),
      rows<GovMeetingDetail["recusals"][number]>(
        db.from("gov_recusals").select("item_id,member_id,note").in("item_id", ids),
      ),
      db
        .from("gov_minutes")
        .select("body,status,approved_at")
        .eq("meeting_id", data.id)
        .maybeSingle(),
      Promise.all(
        data.items.map(
          async (i) =>
            [i, (await call(context, "gov_tally", { _item: i })) as unknown as Tally] as const,
        ),
      ),
    ]);
    if (minutes.error) fail(minutes.error.message);
    return {
      attendance,
      votes,
      recusals,
      minutes: (minutes.data as GovMeetingDetail["minutes"]) ?? null,
      tallies: Object.fromEntries(tallies),
    };
  });

/** Votes and recusals for items in circulation (the caller sees their own vote; runners see all). */
export const getGovCirculation = createServerFn({ method: "GET" })
  .middleware([...base])
  .validator((d: unknown) => z.object({ items: z.array(z.string().uuid()).max(100) }).parse(d))
  .handler(async ({ data, context }) => {
    if (!data.items.length)
      return { circulations: [], votes: [], tallies: {} as Record<string, Tally> };
    const db = context.supabase;
    const [circulations, votes, tallies] = await Promise.all([
      rows<{ item_id: string; opened_at: string; closes_at: string; closed_at: string | null }>(
        db
          .from("gov_circulations")
          .select("item_id,opened_at,closes_at,closed_at")
          .in("item_id", data.items),
      ),
      rows<{ item_id: string; member_id: string; vote: string }>(
        db.from("gov_votes").select("item_id,member_id,vote").in("item_id", data.items),
      ),
      Promise.all(
        data.items.map(
          async (i) =>
            [i, (await call(context, "gov_tally", { _item: i })) as unknown as Tally] as const,
        ),
      ),
    ]);
    return { circulations, votes, tallies: Object.fromEntries(tallies) };
  });

/** Period measures for reports and targets. */
export const getGovMetrics = createServerFn({ method: "GET" })
  .middleware([...base])
  .validator((d: unknown) =>
    z.object({ from: z.string().datetime(), to: z.string().datetime() }).parse(d),
  )
  .handler(async ({ data, context }) =>
    parseMetrics(await call(context, "gov_metrics", { _from: data.from, _to: data.to })),
  );

/** The decision log any signed-in person may read: decisions and reasons, never votes or people. */
export const getPublicDecisions = createServerFn({ method: "GET" })
  .middleware([...base])
  .validator((d: unknown) =>
    z.object({ technologyId: z.string().min(1).max(200).nullable() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const r = await call(
      context,
      "gov_public_decisions",
      data.technologyId ? { _technology: data.technologyId } : {},
    );
    return (r ?? []) as {
      ref: number;
      title: string;
      technology_id: string | null;
      proposed_ring: string | null;
      outcome: string;
      channel: string;
      decision: string;
      consequences: string;
      conditions: string;
      condition_expires: string | null;
      decided_at: string;
      applied: boolean;
    }[];
  });

// ---------- writes ----------
const uuid = z.string().uuid();
const opt = <T extends z.ZodTypeAny>(t: T) => t.optional();
const text = (max: number) => z.string().trim().max(max);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const ring = z.enum(["adopt", "trial", "assess", "hold"]);

const memberPayload = z.object({
  user_id: opt(z.union([uuid, z.literal("")])),
  name: opt(text(120).min(1)),
  title: opt(text(120)),
  role: opt(z.enum(["chair", "member", "secretary", "observer"])),
  is_manager: opt(z.boolean()),
  term_start: opt(z.union([date, z.literal("")])),
  term_end: opt(z.union([date, z.literal("")])),
  active: opt(z.boolean()),
});

const itemPayload = z.object({
  kind: opt(
    z.enum(["request", "ring_move", "new_technology", "retire", "policy", "exception", "other"]),
  ),
  title: opt(text(200).min(3)),
  summary: opt(text(4000)),
  technology_id: opt(z.string().max(200)),
  proposed_ring: opt(z.union([ring, z.literal("")])),
  risk: opt(z.enum(["low", "medium", "high"])),
  fast_track: opt(z.boolean()),
  presenter_member: opt(z.union([uuid, z.literal("")])),
});

const decisionPayload = z.object({
  outcome: z.enum([
    "approved",
    "approved_with_conditions",
    "rejected",
    "changes_requested",
    "deferred",
  ]),
  context: opt(text(4000)),
  options: opt(text(4000)),
  decision: text(4000).min(5),
  consequences: opt(text(4000)),
  conditions: opt(text(2000)),
  condition_expires: opt(z.union([date, z.literal("")])),
  review_on: opt(z.union([date, z.literal("")])),
  is_public: opt(z.boolean()),
});

const op = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("settings_save"),
    p: z.object({
      quorum_mode: opt(z.enum(["auto", "fixed"])),
      quorum_fixed: opt(z.number().int().min(0).max(100)),
      majority_rule: opt(z.enum(["simple", "two_thirds", "unanimous"])),
      decision_sla_days: opt(z.number().int().min(1).max(365)),
      circulation_days: opt(z.number().int().min(1).max(60)),
      requirements: opt(
        z
          .array(z.object({ key: z.string().regex(/^[a-z0-9_]{1,40}$/), label: text(120).min(2) }))
          .max(12),
      ),
    }),
  }),
  z.object({ op: z.literal("member_save"), id: uuid.nullable(), p: memberPayload }),
  z.object({ op: z.literal("item_save"), id: uuid.nullable(), p: itemPayload }),
  z.object({
    op: z.literal("item_requirement"),
    id: uuid,
    key: z.string().max(40),
    done: z.boolean(),
  }),
  z.object({ op: z.literal("item_status"), id: uuid, status: z.enum(["in_review", "withdrawn"]) }),
  z.object({ op: z.literal("item_schedule"), id: uuid, meeting: uuid.nullable() }),
  z.object({ op: z.literal("item_ai_summary"), id: uuid, text: text(4000) }),
  z.object({
    op: z.literal("meeting_save"),
    id: uuid.nullable(),
    p: z.object({
      title: opt(text(160).min(1)),
      scheduled_at: opt(z.string().datetime()),
      location: opt(text(300)),
    }),
  }),
  z.object({ op: z.literal("meeting_delete"), id: uuid }),
  z.object({
    op: z.literal("meeting_advance"),
    id: uuid,
    to: z.enum(["prepared", "in_session", "minutes", "closed"]),
  }),
  z.object({
    op: z.literal("attendance_set"),
    meeting: uuid,
    member: uuid,
    status: z.enum(["present", "absent", "excused"]),
  }),
  z.object({ op: z.literal("agenda_order"), meeting: uuid, ids: z.array(uuid).max(100) }),
  z.object({ op: z.literal("minutes_save"), meeting: uuid, body: z.string().max(50000) }),
  z.object({ op: z.literal("minutes_approve"), meeting: uuid }),
  z.object({
    op: z.literal("vote_cast"),
    item: uuid,
    vote: z.enum(["approve", "reject", "abstain"]),
  }),
  z.object({
    op: z.literal("vote_record"),
    item: uuid,
    member: uuid,
    vote: z.enum(["approve", "reject", "abstain"]),
  }),
  z.object({
    op: z.literal("recusal_set"),
    item: uuid,
    member: uuid,
    on: z.boolean(),
    note: text(500),
  }),
  z.object({
    op: z.literal("circulation_open"),
    item: uuid,
    days: z.number().int().min(1).max(60).nullable(),
  }),
  z.object({ op: z.literal("decide"), item: uuid, p: decisionPayload }),
  z.object({ op: z.literal("fast_track"), item: uuid, p: decisionPayload }),
  z.object({ op: z.literal("decision_apply"), id: uuid }),
  z.object({
    op: z.literal("decision_review"),
    id: uuid,
    status: z.enum(["achieved", "partly", "not_achieved"]),
    note: text(2000),
  }),
  z.object({
    op: z.literal("action_save"),
    id: uuid.nullable(),
    p: z.object({
      title: opt(text(300).min(3)),
      decision_id: opt(z.union([uuid, z.literal("")])),
      item_id: opt(z.union([uuid, z.literal("")])),
      owner_member: opt(z.union([uuid, z.literal("")])),
      due_on: opt(z.union([date, z.literal("")])),
    }),
  }),
  z.object({
    op: z.literal("action_progress"),
    id: uuid,
    progress: z.number().int().min(0).max(100).nullable(),
    status: z.enum(["open", "in_progress", "done", "cancelled"]).nullable(),
  }),
  z.object({
    op: z.literal("exception_save"),
    id: uuid.nullable(),
    p: z.object({
      technology_id: opt(z.string().max(200)),
      title: opt(text(200).min(3)),
      standard: opt(text(500)),
      rationale: opt(text(2000)),
      decision_id: opt(z.union([uuid, z.literal("")])),
      granted_on: opt(z.union([date, z.literal("")])),
      expires_on: opt(date),
      status: opt(z.enum(["active", "revoked"])),
    }),
  }),
  z.object({
    op: z.literal("target_save"),
    id: uuid.nullable(),
    p: z.object({
      period: opt(z.string().regex(/^\d{4}-Q[1-4]$/)),
      title: opt(text(200).min(3)),
      metric: opt(
        z.enum([
          "decision_lead_time",
          "decisions_on_time",
          "execution_rate",
          "actions_on_time",
          "impact_achieved",
          "manual",
        ]),
      ),
      target: opt(z.number().min(0).max(100000)),
      manual_value: opt(z.union([z.number().min(0).max(100000), z.literal("")])),
      owner_member: opt(z.union([uuid, z.literal("")])),
    }),
  }),
  z.object({ op: z.literal("target_delete"), id: uuid }),
]);
export type GovOp = z.infer<typeof op>;

/** jsonb payload: drop undefined keys so the database keeps current values for them. */
const json = (p: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) as never;

async function run(ctx: Ctx, o: GovOp): Promise<unknown> {
  switch (o.op) {
    case "settings_save":
      return call(ctx, "gov_settings_save", { _p: json(o.p) });
    case "member_save":
      return call(ctx, "gov_member_save", { _id: o.id, _p: json(o.p) });
    case "item_save":
      return call(ctx, "gov_item_save", { _id: o.id, _p: json(o.p) });
    case "item_requirement":
      return call(ctx, "gov_item_requirement", { _id: o.id, _key: o.key, _done: o.done });
    case "item_status":
      return call(ctx, "gov_item_set_status", { _id: o.id, _status: o.status });
    case "item_schedule":
      return call(ctx, "gov_item_schedule", { _id: o.id, _meeting: o.meeting });
    case "item_ai_summary":
      return call(ctx, "gov_item_ai_summary", { _id: o.id, _text: o.text });
    case "meeting_save":
      return call(ctx, "gov_meeting_save", { _id: o.id, _p: json(o.p) });
    case "meeting_delete":
      return call(ctx, "gov_meeting_delete", { _id: o.id });
    case "meeting_advance":
      return call(ctx, "gov_meeting_advance", { _id: o.id, _to: o.to });
    case "attendance_set":
      return call(ctx, "gov_attendance_set", {
        _meeting: o.meeting,
        _member: o.member,
        _status: o.status,
      });
    case "agenda_order":
      return call(ctx, "gov_agenda_order", { _meeting: o.meeting, _ids: o.ids });
    case "minutes_save":
      return call(ctx, "gov_minutes_save", { _meeting: o.meeting, _body: o.body });
    case "minutes_approve":
      return call(ctx, "gov_minutes_approve", { _meeting: o.meeting });
    case "vote_cast":
      return call(ctx, "gov_vote_cast", { _item: o.item, _vote: o.vote });
    case "vote_record":
      return call(ctx, "gov_vote_record", { _item: o.item, _member: o.member, _vote: o.vote });
    case "recusal_set":
      return call(ctx, "gov_recusal_set", {
        _item: o.item,
        _member: o.member,
        _on: o.on,
        _note: o.note,
      });
    case "circulation_open":
      return call(ctx, "gov_circulation_open", { _item: o.item, _days: o.days as number });
    case "decide":
      return call(ctx, "gov_decide", { _item: o.item, _p: json(o.p) });
    case "fast_track":
      return call(ctx, "gov_fast_track", { _item: o.item, _p: json(o.p) });
    case "decision_apply":
      return call(ctx, "gov_decision_apply", { _id: o.id });
    case "decision_review":
      return call(ctx, "gov_decision_review", { _id: o.id, _status: o.status, _note: o.note });
    case "action_save":
      return call(ctx, "gov_action_save", { _id: o.id, _p: json(o.p) });
    case "action_progress":
      return call(ctx, "gov_action_progress", {
        _id: o.id,
        _progress: o.progress as number,
        _status: o.status,
      });
    case "exception_save":
      return call(ctx, "gov_exception_save", { _id: o.id, _p: json(o.p) });
    case "target_save":
      return call(ctx, "gov_target_save", { _id: o.id, _p: json(o.p) });
    case "target_delete":
      return call(ctx, "gov_target_delete", { _id: o.id });
  }
}

/** Every committee write. The database function named by `op` checks permission and rules. */
export const govMutate = createServerFn({ method: "POST" })
  .middleware([...base])
  .validator((d: unknown) => op.parse(d))
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "governance:govMutate");
    const svc = govOpService(data.op);
    if (svc !== "committee.view") await requireService(context.supabase, svc);
    const result = await run(context, data);
    return { ok: true as const, id: typeof result === "string" ? result : null };
  });

// ---------- AI assist (through the shared budgeted provider gate) ----------
type AiResult = { ok: true; text: string } | { ok: false; error: string };

const requestId = z
  .string()
  .min(8)
  .max(80)
  .regex(/^[\w-]+$/);
const aiBase = [
  requireSupabaseAuth,
  featureGuard("ai"),
  featureGuard("governance_committee"),
] as const;

async function aiDraft(ctx: Ctx, key: string, system: string, user: string): Promise<AiResult> {
  const { requireAiAccount } = await import("@/lib/ai-protection.server");
  const blocked = await requireAiAccount(ctx.supabase, ctx.userId);
  if (blocked) return blocked;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { runProviderText } = await import("@/lib/ai-run.server");
  const r = await runProviderText({
    supabaseAdmin,
    userId: ctx.userId,
    requestKey: key,
    system,
    user: user.slice(0, 11000),
    effort: "low",
  });
  return r.ok ? { ok: true, text: r.text.trim().slice(0, 4000) } : { ok: false, error: r.error };
}

/** Drafts a short briefing for one committee item; the runner reviews it before saving. */
export const govAiItemSummary = createServerFn({ method: "POST" })
  .middleware([...aiBase])
  .validator((d: unknown) => z.object({ id: uuid, requestId }).parse(d))
  .handler(async ({ data, context }): Promise<AiResult> => {
    await requireAuthRate(context.userId, "governance:govAiItemSummary");
    const acc = await access(context);
    if (!acc.canRun)
      return { ok: false, error: "Only the chair, secretary or a manager can use this." };
    const { data: item, error } = await context.supabase
      .from("gov_items")
      .select("ref,kind,title,summary,technology_id,proposed_ring,risk,requirements")
      .eq("id", data.id)
      .maybeSingle();
    if (error || !item) return { ok: false, error: "Item not found." };
    return aiDraft(
      context,
      data.requestId,
      "You prepare briefings for a technology governance committee. Write plain English, at most 150 words: what is asked, why it matters, the main risks, and the open questions the committee should settle. No preamble, no markdown headings.",
      JSON.stringify(item),
    );
  });

/**
 * Briefing pack before a meeting: one short brief per agenda item, with earlier committee
 * decisions on the same technology or kind of request as precedents. Any committee reader may use it.
 */
export const govAiMeetingPrep = createServerFn({ method: "POST" })
  .middleware([...aiBase])
  .validator((d: unknown) => z.object({ meeting: uuid, requestId }).parse(d))
  .handler(async ({ data, context }): Promise<AiResult> => {
    await requireAuthRate(context.userId, "governance:govAiMeetingPrep");
    const acc = await access(context);
    if (!acc.allowed) return { ok: false, error: "Only committee members can use this." };
    const db = context.supabase;
    const [meeting, items] = await Promise.all([
      db.from("gov_meetings").select("title,scheduled_at").eq("id", data.meeting).maybeSingle(),
      db
        .from("gov_items")
        .select("id,ref,kind,title,summary,technology_id,proposed_ring,risk,requirements")
        .eq("meeting_id", data.meeting)
        .order("agenda_order"),
    ]);
    if (!meeting.data) return { ok: false, error: "Meeting not found." };
    const agenda = items.data ?? [];
    if (!agenda.length) return { ok: false, error: "The agenda is empty." };
    const { data: past } = await db
      .from("gov_decisions")
      .select("item_id,outcome,decision,conditions,decided_at")
      .order("decided_at", { ascending: false })
      .limit(40);
    const pastIds = [...new Set((past ?? []).map((d) => d.item_id))];
    const { data: pastItems } = pastIds.length
      ? await db.from("gov_items").select("id,ref,kind,title,technology_id").in("id", pastIds)
      : { data: [] };
    const byId = new Map((pastItems ?? []).map((i) => [i.id, i]));
    const agendaIds = new Set(agenda.map((i) => i.id));
    const precedents = (past ?? [])
      .filter((d) => !agendaIds.has(d.item_id) && byId.has(d.item_id))
      .map((d) => {
        const i = byId.get(d.item_id)!;
        return {
          ref: `GOV-${i.ref}`,
          kind: i.kind,
          title: i.title,
          technology: i.technology_id,
          outcome: d.outcome,
          decided: String(d.decided_at).slice(0, 10),
          decision: String(d.decision ?? "").slice(0, 200),
          conditions: String(d.conditions ?? "").slice(0, 160),
        };
      });
    const facts = {
      meeting: meeting.data,
      agenda: agenda.map((i) => ({
        ref: `GOV-${i.ref}`,
        kind: i.kind,
        title: i.title,
        summary: String(i.summary ?? "").slice(0, 800),
        technology: i.technology_id,
        proposedRing: i.proposed_ring,
        risk: i.risk,
        requirements: i.requirements,
      })),
      earlierDecisions: precedents,
    };
    return aiDraft(
      context,
      data.requestId,
      "You prepare the briefing pack a technology governance committee reads before a meeting. Use only the facts given. Plain text. " +
        "For each agenda item, in order: a line with its reference and title, then at most 80 words on what is asked, the main risk and the open questions, " +
        "then 'Precedents:' listing earlier decisions on the same technology or the same kind of item (reference, outcome, date), or 'none'. " +
        "End with 'For the chair:' and up to three points that need time in the meeting. Do not invent names, votes or reasons.",
      JSON.stringify(facts),
    );
  });

/** Impact of one committee item: which technologies and teams are affected, risks and a recommendation. */
export const govAiImpact = createServerFn({ method: "POST" })
  .middleware([...aiBase])
  .validator((d: unknown) => z.object({ id: uuid, requestId }).parse(d))
  .handler(async ({ data, context }): Promise<ToolResult<ImpactAnalysis>> => {
    await requireAuthRate(context.userId, "governance:govAiImpact");
    const acc = await access(context);
    if (!acc.canRun)
      return { ok: false, error: "Only the chair, secretary or a manager can use this." };
    const { data: item, error } = await context.supabase
      .from("gov_items")
      .select("ref,kind,title,summary,technology_id,proposed_ring,risk,requirements")
      .eq("id", data.id)
      .maybeSingle();
    if (error || !item) return { ok: false, error: "Item not found." };
    const { loadRadarContext, catalog, itemFacts, runTool } = await import("./ai-tools.server");
    const ctx = await loadRadarContext(context.supabase);
    const tech = ctx.items.find((i) => i.id === item.technology_id);
    return runTool<ImpactAnalysis>({
      db: context.supabase,
      userId: context.userId,
      requestId: data.requestId,
      schemaName: "impact",
      schema: IMPACT_SCHEMA,
      instructions:
        "Assess the impact of this governance committee item before the vote. affected: technologies on the radar (exact names) and teams that would be affected, each with how. " +
        "risks: up to 5. recommendation: one or two sentences; the committee decides. " +
        `Radar:\n${catalog(ctx)}`,
      input: JSON.stringify({ item, technology: tech ? itemFacts(tech) : null }),
    });
  });

/** Drafts meeting minutes from the agenda, attendance and recorded decisions; editable before saving. */
export const govAiMinutesDraft = createServerFn({ method: "POST" })
  .middleware([...aiBase])
  .validator((d: unknown) => z.object({ meeting: uuid, requestId }).parse(d))
  .handler(async ({ data, context }): Promise<AiResult> => {
    await requireAuthRate(context.userId, "governance:govAiMinutesDraft");
    const acc = await access(context);
    if (!acc.canRun)
      return { ok: false, error: "Only the chair, secretary or a manager can use this." };
    const db = context.supabase;
    const [meeting, items, attendance, members] = await Promise.all([
      db
        .from("gov_meetings")
        .select("title,scheduled_at,location,quorum_required")
        .eq("id", data.meeting)
        .maybeSingle(),
      db
        .from("gov_items")
        .select("id,ref,title,kind")
        .eq("meeting_id", data.meeting)
        .order("agenda_order"),
      db.from("gov_attendance").select("member_id,status").eq("meeting_id", data.meeting),
      db.from("gov_members").select("id,name,role"),
    ]);
    if (!meeting.data) return { ok: false, error: "Meeting not found." };
    const ids = (items.data ?? []).map((i) => i.id);
    const { data: decisions } = ids.length
      ? await db
          .from("gov_decisions")
          .select("item_id,outcome,decision,conditions,votes_for,votes_against,votes_abstain")
          .in("item_id", ids)
      : { data: [] };
    const names = new Map((members.data ?? []).map((m) => [m.id, `${m.name} (${m.role})`]));
    const facts = {
      meeting: meeting.data,
      attendance: (attendance.data ?? []).map((a) => ({
        who: names.get(a.member_id) ?? "member",
        status: a.status,
      })),
      agenda: (items.data ?? []).map((i) => ({
        ref: `GOV-${i.ref}`,
        title: i.title,
        decisions: (decisions ?? []).filter((d) => d.item_id === i.id),
      })),
    };
    return aiDraft(
      context,
      data.requestId,
      "You draft minutes for a technology governance committee. Use only the facts given. Plain text with short sections: Attendance, then one paragraph per agenda item with the decision, the vote and any conditions, then Actions to follow up. Do not invent names, votes or reasons.",
      JSON.stringify(facts),
    );
  });
