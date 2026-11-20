// Private helpers shared by the committee server functions (RPC wrapper, schemas, mappers, loaders).
// Not a server-function module: only committee-*.functions.ts files import it.
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { typedRpc, type RpcArgsParam, type RpcName, type RpcReturns } from "./typed-rpc";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { safeDbMessage } from "./safe-db-error";
import {
  committeeErrorText,
  type ActionItem,
  type AgendaItem,
  type CirculationState,
  type MatterArising,
  type Recusal,
  type VoteCastBy,
  type CommitteeMeeting,
  type CommitteeMember,
  type ItemLink,
  type MeetingDetail,
  type MemberRole,
  type MinutesDraft,
} from "./committee";
import { mattersArising } from "./committee-followup";
import { parseRules, type CommitteeRules, type VoteResult } from "./committee-rules";

export type Ctx = { supabase: SupabaseClient; userId: string };

/** Typed against the generated schema (`typed-rpc.ts`); nullable-argument gaps live in `RpcArgOverrides`. */
export const rpc = <F extends RpcName>(ctx: Ctx, fn: F, ...args: RpcArgsParam<F>) =>
  typedRpc(ctx.supabase, fn, ...args);

export const fail = (msg: string | undefined): never => {
  throw new Error(committeeErrorText(safeDbMessage(msg, "committee")));
};

/** `call<"fn", T>` names the function twice so the result type can be stated while arguments stay checked. */
export async function call<F extends RpcName, T = RpcReturns<F>>(
  ctx: Ctx,
  fn: F,
  ...args: RpcArgsParam<F>
): Promise<T> {
  const { data, error } = await rpc(ctx, fn, ...args);
  if (error) fail(error.message);
  return data as T;
}

/** Server-side capability check: admins and committee managers only (feature checked by middleware + DB). */
export async function requireCommittee(ctx: Ctx) {
  const ok = await call<"committee_access", boolean>(ctx, "committee_access");
  if (!ok) throw new Error(committeeErrorText("not_authorized"));
}

export const base = [requireSupabaseAuth, featureGuard("governance_committee")] as const;

export const uuid = z.string().uuid();

export const nullableUuid = uuid.nullable();

export const ring = z.enum(["adopt", "trial", "assess", "hold"]);

export const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const ok = { ok: true } as const;

export type Row = Record<string, unknown>;

export const str = (v: unknown) => (v == null ? "" : String(v));

export const strOrNull = (v: unknown) => (v == null ? null : String(v));

export const mapMember = (r: Row): CommitteeMember => ({
  id: str(r["id"]),
  fullName: str(r["full_name"]),
  jobTitle: str(r["job_title"]),
  email: str(r["email"]),
  active: Boolean(r["active"]),
  role: (str(r["role"]) || "member") as MemberRole,
  isSample: r["is_sample"] === true,
  userId: strOrNull(r["user_id"]),
});

export const mapMeeting = (r: Row): CommitteeMeeting => ({
  id: str(r["id"]),
  title: str(r["title"]),
  meetsAt: str(r["meets_at"]),
  location: str(r["location"]),
  periodLabel: str(r["period_label"]),
  status: r["status"] as CommitteeMeeting["status"],
  summary: str(r["summary"]),
  finalizedAt: strOrNull(r["finalized_at"]),
});

export const mapLinks = (v: unknown): ItemLink[] =>
  Array.isArray(v)
    ? v
        .filter((x): x is Row => !!x && typeof x === "object")
        .map((x) => ({ title: str(x["title"]), url: str(x["url"]) }))
        .filter((x) => x.url.startsWith("https://"))
    : [];

export const mapAgenda = (r: Row): AgendaItem => ({
  id: str(r["id"]),
  sort: Number(r["sort"] ?? 0),
  sourceKind: r["source_kind"] as AgendaItem["sourceKind"],
  sourceRef: strOrNull(r["source_ref"]),
  itemId: strOrNull(r["item_id"]),
  title: str(r["title"]),
  snapshot: (r["source_snapshot"] ?? {}) as AgendaItem["snapshot"],
  proposal: (r["proposal"] ?? null) as AgendaItem["proposal"],
  proposalQuadrant: strOrNull(r["proposal_quadrant"]),
  proposalRing: strOrNull(r["proposal_ring"]),
  proposalNote: str(r["proposal_note"]),
  outcome: (r["outcome"] ?? null) as AgendaItem["outcome"],
  decision: (r["decision"] ?? null) as AgendaItem["decision"],
  targetQuadrant: strOrNull(r["target_quadrant"]),
  fromRing: strOrNull(r["from_ring"]),
  toRing: strOrNull(r["to_ring"]),
  rationale: str(r["rationale"]),
  voteNote: str(r["vote_note"]),
  voteResult: (r["vote_result"] ?? null) as VoteResult | null,
  overrideReason: strOrNull(r["override_reason"]),
  decidedAt: strOrNull(r["decided_at"]),
  appliedAt: strOrNull(r["applied_at"]),
  appliedChangeEventId:
    r["applied_change_event_id"] == null ? null : Number(r["applied_change_event_id"]),
  links: mapLinks(r["attachments"]),
});

export const mapAction = (r: Row): ActionItem => ({
  id: str(r["id"]),
  description: str(r["description"]),
  ownerMemberId: strOrNull(r["owner_member_id"]),
  ownerName: str(r["owner_name"]),
  dueDate: strOrNull(r["due_date"]),
  status: (str(r["status"]) || "open") as ActionItem["status"],
  agendaItemId: strOrNull(r["agenda_item_id"]),
});

export const mapRecusal = (r: Row): Recusal => ({
  agendaItemId: str(r["agenda_item_id"]),
  memberId: str(r["member_id"]),
  kind: r["kind"] === "requester" ? "requester" : "declared",
  reason: str(r["reason"]),
  declaredAt: strOrNull(r["declared_at"]),
});

export const mapCirculation = (v: unknown): CirculationState | null => {
  if (!v || typeof v !== "object") return null;
  const r = v as Row;
  const n = (x: unknown) => Number(x ?? 0) || 0;
  return {
    id: str(r["id"]),
    openedAt: str(r["openedAt"]),
    deadline: str(r["deadline"]),
    eligible: n(r["eligible"]),
    cast: n(r["cast"]),
    required: n(r["required"]),
    met: r["met"] === true,
    linked: n(r["linked"]),
    linkedVoted: n(r["linkedVoted"]),
    allVoted: r["allVoted"] === true,
    deadlinePassed: r["deadlinePassed"] === true,
  };
};

/** Recusals for agenda items (declared, frozen and live requester recusals); committee users only. */
export async function loadRecusals(ctx: Ctx, ids: string[]): Promise<Recusal[]> {
  if (!ids.length) return [];
  const rows = await call<"committee_item_recusals", unknown>(ctx, "committee_item_recusals", {
    _items: ids,
  });
  return Array.isArray(rows) ? (rows as Row[]).map(mapRecusal) : [];
}

/** Committee rules + readiness from committee_rules_get (falls back to defaults if not installed yet). */
export async function loadRules(ctx: Ctx): Promise<CommitteeRules> {
  const { data, error } = await rpc(ctx, "committee_rules_get");
  if (error) {
    if (/not_authorized|permission|42501/i.test(error.message)) fail(error.message);
    return parseRules(null);
  }
  return parseRules(data);
}

export async function loadMeetingDetail(ctx: Ctx, id: string): Promise<MeetingDetail> {
  const db = ctx.supabase;
  const [mt, at, ag, ac, mb, rules, allMt, openAc, minutes] = await Promise.all([
    db.from("committee_meetings").select("*").eq("id", id).maybeSingle(),
    db.from("committee_attendance").select("member_id,status").eq("meeting_id", id),
    db.from("committee_agenda_items").select("*").eq("meeting_id", id).order("sort"),
    db.from("committee_actions").select("*").eq("meeting_id", id).order("created_at"),
    db.from("committee_members").select("*").order("full_name"),
    loadRules(ctx),
    db.from("committee_meetings").select("id,title,meets_at"),
    db.from("committee_actions").select("*").neq("status", "done").neq("meeting_id", id),
    loadMinutes(ctx, id),
  ]);
  const err =
    mt.error ?? at.error ?? ag.error ?? ac.error ?? mb.error ?? allMt.error ?? openAc.error;
  if (err) fail(err.message);
  if (!mt.data) fail("not_found");
  const agenda = (ag.data ?? []).map((r) => mapAgenda(r as Row));
  const ids = agenda.map((a) => a.id);
  const [vt, cm, rc, ci] = ids.length
    ? await Promise.all([
        db
          .from("committee_votes")
          .select("agenda_item_id,member_id,vote,cast_by")
          .in("agenda_item_id", ids),
        db.from("committee_comments").select("agenda_item_id").in("agenda_item_id", ids),
        loadRecusals(ctx, ids),
        db
          .from("committee_circulations")
          .select("agenda_item_id")
          .in("agenda_item_id", ids)
          .eq("status", "open"),
      ])
    : ([
        { data: [], error: null },
        { data: [], error: null },
        [],
        { data: [], error: null },
      ] as const);
  if (vt.error ?? cm.error ?? ci.error) fail((vt.error ?? cm.error ?? ci.error)?.message);
  const circulations: Record<string, CirculationState> = {};
  const openItems = ((ci.data ?? []) as Row[]).map((c) => str(c["agenda_item_id"]));
  const states = await Promise.all(
    openItems.map((item) => call(ctx, "committee_circulation_state", { _item: item })),
  );
  openItems.forEach((item, i) => {
    const state = mapCirculation(states[i]);
    if (state) circulations[item] = state;
  });
  const meetingRefs = ((allMt.data ?? []) as Row[]).map((r) => ({
    id: str(r["id"]),
    title: str(r["title"]),
    meetsAt: str(r["meets_at"]),
  }));
  const meetingRow = mt.data as Row;
  const arising: MatterArising[] =
    meetingRow["status"] === "finalized"
      ? []
      : mattersArising(
          ((openAc.data ?? []) as Row[]).map((r) => ({
            ...mapAction(r),
            meetingId: str(r["meeting_id"]),
          })),
          meetingRefs,
          id,
        );
  const commentCounts: Record<string, number> = {};
  for (const c of (cm.data ?? []) as Row[]) {
    const k = str(c["agenda_item_id"]);
    commentCounts[k] = (commentCounts[k] ?? 0) + 1;
  }
  return {
    meeting: mapMeeting(mt.data as Row),
    attendance: (at.data ?? []).map((r) => ({
      memberId: str((r as Row)["member_id"]),
      status: (r as Row)["status"] as never,
    })),
    agenda,
    actions: (ac.data ?? []).map((r) => mapAction(r as Row)),
    members: (mb.data ?? []).map((r) => mapMember(r as Row)),
    votes: ((vt.data ?? []) as Row[]).map((v) => ({
      agendaItemId: str(v["agenda_item_id"]),
      memberId: str(v["member_id"]),
      vote: v["vote"] as never,
      castBy: (v["cast_by"] === "self" ? "self" : "proxy") as VoteCastBy,
    })),
    recusals: [...rc],
    circulations,
    mattersArising: arising,
    quorum: rules.required,
    rules,
    commentCounts,
    minutes,
  };
}

/** Minutes draft (committee managers via RLS); absent before batch G part 3 is installed. */
export async function loadMinutes(ctx: Ctx, id: string): Promise<MinutesDraft | null> {
  const { data, error } = await (ctx.supabase as unknown as SupabaseClient)
    .from("committee_minutes" as never)
    .select("body_en,updated_at")
    .eq("meeting_id", id)
    .maybeSingle();
  if (error || !data) return null;
  const r = data as Row;
  return { en: str(r["body_en"]), updatedAt: strOrNull(r["updated_at"]) };
}
