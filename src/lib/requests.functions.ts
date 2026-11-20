import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { dbError } from "./safe-db-error";
import { assertActiveAdmin } from "./admin-guard";
import { COMMITTEE_PREFIX, LONG_MAX, requestSubmitSchema } from "./requests";
import { typedRpc } from "@/lib/typed-rpc";

const id = z.string().uuid();
const reason = z.string().trim().min(1).max(LONG_MAX);

/** Owner withdraws an open request (database checks owner, status and revision). */
export const withdrawRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("requests")])
  .inputValidator((d: unknown) => z.object({ id, reason, revision: z.number().int() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("request_withdraw", {
      _id: data.id,
      _reason: data.reason,
      _expected_revision: data.revision,
    });
    if (error) throw dbError(error.message);
    return { ok: true };
  });

/** Owner edits an open request; the database revalidates the payload. */
export const updateRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("requests")])
  .inputValidator((d: unknown) =>
    z.object({ id, revision: z.number().int(), request: requestSubmitSchema }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("request_update", {
      _id: data.id,
      _payload: data.request.payload,
      _expected_revision: data.revision,
    });
    if (error) throw dbError(error.message);
    return { ok: true };
  });

/** Committee meetings still accepting agenda items (read as the caller; RLS limits to committee staff). */
export const listOpenCommitteeMeetings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("requests"), featureGuard("governance_committee")])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("committee_meetings")
      .select("id,title,meets_at,status")
      .in("status", ["draft", "review"])
      .order("meets_at", { ascending: true })
      .limit(50);
    if (error) throw dbError(error.message);
    return (data ?? []) as { id: string; title: string; meets_at: string | null; status: string }[];
  });

/** Adds the request to a meeting agenda, then records why in the request thread (request_act comment). */
export const sendRequestToCommittee = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("requests"), featureGuard("governance_committee")])
  .inputValidator((d: unknown) =>
    z.object({ id, meetingId: id, reason, title: z.string().trim().min(1).max(160) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertActiveAdmin(context, "request_committee");
    const add = await typedRpc(context.supabase, "committee_agenda_add", {
      _meeting: data.meetingId,
      _kind: "request",
      _ref: data.id,
      _entry: null,
      _title: data.title,
    });
    if (add.error) throw dbError(add.error.message);
    const { error } = await context.supabase.rpc("request_act", {
      _id: data.id,
      _action: "comment",
      _reason: `${COMMITTEE_PREFIX}: ${data.reason}`.slice(0, LONG_MAX),
    });
    if (error) throw dbError(error.message);
    return { ok: true };
  });

export interface RequestCommitteeStatus {
  meetingTitle: string;
  meetsAt: string | null;
  meetingStatus: string;
  outcome: string | null;
  decidedAt: string | null;
  rationale: string | null;
  appliedAt: string | null;
}

/**
 * Committee progress for one request. The caller must be able to read the request (RLS as the
 * caller); only then are the matching agenda rows read with the service role, projecting
 * meeting title/date/status and the outcome. Rationale is shown only once minutes are final.
 */
export const getRequestCommittee = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("requests")])
  .inputValidator((d: unknown) => z.object({ id }).parse(d))
  .handler(async ({ data, context }): Promise<RequestCommitteeStatus[]> => {
    const { data: own, error } = await context.supabase
      .from("technology_requests")
      .select("id")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw dbError(error.message);
    if (!own) return [];
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error: e2 } = await supabaseAdmin
      .from("committee_agenda_items")
      .select("outcome,decided_at,rationale,applied_at,committee_meetings(title,meets_at,status)")
      .eq("source_kind", "request")
      .eq("source_ref", data.id)
      .order("created_at", { ascending: true })
      .limit(20);
    if (e2) throw dbError(e2.message);
    return (rows ?? []).map((r) => {
      const m = (
        r as unknown as {
          committee_meetings: { title: string; meets_at: string | null; status: string } | null;
        }
      ).committee_meetings;
      const final = m?.status === "finalized";
      return {
        meetingTitle: m?.title ?? "Committee meeting",
        meetsAt: m?.meets_at ?? null,
        meetingStatus: m?.status ?? "draft",
        outcome: final ? (r.outcome ?? null) : null,
        decidedAt: final ? (r.decided_at ?? null) : null,
        rationale: final ? (r.rationale ?? null) : null,
        appliedAt: r.applied_at ?? null,
      };
    });
  });
