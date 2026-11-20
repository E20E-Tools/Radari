import { requireAuthRate } from "./auth-rate.server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { AgendaItem } from "./committee";
import type { DecisionRecusal, DecisionRow } from "./committee-flow";
import {
  fail,
  call,
  requireCommittee,
  base,
  uuid,
  ok,
  type Row,
  str,
  strOrNull,
  mapMeeting,
  mapAgenda,
  loadRecusals,
} from "./committee-shared.server";

/** Approved radar changes still waiting to be applied (follow-up panel and admin attention). */
export interface UnappliedDecision {
  id: string;
  title: string;
  meetingId: string;
  meetingTitle: string;
  itemId: string | null;
  outcome: AgendaItem["outcome"];
  decision: AgendaItem["decision"];
  fromRing: string | null;
  toRing: string | null;
  targetQuadrant: string | null;
  decidedAt: string | null;
  appliedAt: string | null;
}

/** Decision register: every decided agenda item with its meeting and radar-apply state. */
export const listCommitteeDecisions = createServerFn({ method: "GET" })
  .middleware([...base])
  .handler(async ({ context }): Promise<DecisionRow[]> => {
    await requireCommittee(context);
    const db = context.supabase;
    const [ag, mt, mb] = await Promise.all([
      db
        .from("committee_agenda_items")
        .select("*")
        .order("decided_at", { ascending: false, nullsFirst: false })
        .limit(2000),
      db.from("committee_meetings").select("*"),
      db.from("committee_members").select("id,full_name"),
    ]);
    if (ag.error ?? mt.error ?? mb.error) fail((ag.error ?? mt.error ?? mb.error)?.message);
    const meetings = new Map(
      (mt.data ?? []).map((r) => [str((r as Row)["id"]), mapMeeting(r as Row)]),
    );
    const names = new Map(
      ((mb.data ?? []) as Row[]).map((r) => [str(r["id"]), str(r["full_name"])]),
    );
    const decided = ((ag.data ?? []) as Row[]).filter((r) => r["decision"] != null);
    const recusals = new Map<string, DecisionRecusal[]>();
    for (const r of await loadRecusals(
      context,
      decided.map((d) => str(d["id"])),
    )) {
      const list = recusals.get(r.agendaItemId) ?? [];
      list.push({ name: names.get(r.memberId) ?? "—", kind: r.kind, reason: r.reason });
      recusals.set(r.agendaItemId, list);
    }
    return decided.map((r) => {
      const a = mapAgenda(r);
      const mm = meetings.get(str(r["meeting_id"]));
      return {
        id: a.id,
        meetingId: str(r["meeting_id"]),
        meetingTitle: mm?.title ?? "",
        meetsAt: mm?.meetsAt ?? "",
        meetingStatus: mm?.status ?? "draft",
        title: a.title,
        itemId: a.itemId,
        outcome: a.outcome,
        decision: a.decision,
        fromRing: a.fromRing,
        toRing: a.toRing,
        targetQuadrant: a.targetQuadrant,
        rationale: a.rationale,
        voteNote: a.voteNote,
        voteResult: a.voteResult,
        overrideReason: a.overrideReason,
        decidedAt: a.decidedAt,
        appliedAt: a.appliedAt,
        recusals: recusals.get(a.id) ?? [],
      };
    });
  });

// ---- Members and settings

export const decideCommitteeItem = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: uuid,
        outcome: z.enum(["approved", "rejected", "deferred", "changes_requested"]).nullable(),
        rationale: z.string().trim().max(2000),
        overrideReason: z.string().trim().max(2000).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:decideCommitteeItem");
    // The database computes the vote result and requires an override reason when the outcome departs from it.
    await call(context, "committee_item_record_decision", {
      _id: data.id,
      _outcome: data.outcome,
      _rationale: data.rationale,
      _override_reason: data.overrideReason?.trim() || null,
    });
    return ok;
  });

/** Explicit apply through radar_mutate_item (role, quadrant scope, revision and reason enforced in the DB). */
export const applyCommitteeDecision = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z.object({ id: uuid, expectedRevision: z.number().int().nullable() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:applyCommitteeDecision");
    const ev = await call<"committee_apply_decision", number | null>(
      context,
      "committee_apply_decision",
      {
        _id: data.id,
        _expected_revision: data.expectedRevision,
      },
    );
    return { ok: true, changeEventId: ev };
  });

// ---- Follow-ups

export interface ItemCommitteeDecision {
  decision: string;
  fromRing: string | null;
  toRing: string | null;
  targetQuadrant: string | null;
  rationale: string;
  meetingTitle: string;
  meetsAt: string;
  applied: boolean;
}

/** Latest finalized decision for a technology; role holders only (DB returns nothing otherwise). */
export const getItemCommitteeDecision = createServerFn({ method: "GET" })
  .middleware([...base])
  .inputValidator((d: unknown) => z.object({ itemId: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data, context }): Promise<ItemCommitteeDecision | null> => {
    const rows = await call<"committee_latest_decision", Record<string, unknown>[]>(
      context,
      "committee_latest_decision",
      {
        _item: data.itemId,
      },
    );
    const r = rows?.[0];
    if (!r) return null;
    return {
      decision: String(r["decision"]),
      fromRing: (r["from_ring"] as string | null) ?? null,
      toRing: (r["to_ring"] as string | null) ?? null,
      targetQuadrant: (r["target_quadrant"] as string | null) ?? null,
      rationale: String(r["rationale"] ?? ""),
      meetingTitle: String(r["meeting_title"]),
      meetsAt: String(r["meets_at"]),
      applied: Boolean(r["applied"]),
    };
  });

export interface PublicCommitteeDecision {
  outcome: AgendaItem["outcome"];
  decision: AgendaItem["decision"];
  fromRing: string | null;
  toRing: string | null;
  decidedOn: string;
}

/** Latest finalized decision for a technology, public-safe fields only (any signed-in active account). */
export const getItemPublicCommitteeDecision = createServerFn({ method: "GET" })
  .middleware([...base])
  .inputValidator((d: unknown) => z.object({ itemId: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data, context }): Promise<PublicCommitteeDecision | null> => {
    const rows = await call<"committee_public_decision", Row[]>(
      context,
      "committee_public_decision",
      { _item: data.itemId },
    );
    const r = rows?.[0];
    if (!r) return null;
    return {
      outcome: (r["outcome"] ?? null) as AgendaItem["outcome"],
      decision: (r["decision"] ?? null) as AgendaItem["decision"],
      fromRing: strOrNull(r["from_ring"]),
      toRing: strOrNull(r["to_ring"]),
      decidedOn: str(r["decided_on"]),
    };
  });

// ---- Batch G part 3: meeting preferences, minutes draft, pre-read pack and committee KPIs
