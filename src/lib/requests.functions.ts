import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { dbError } from "./safe-db-error";
import { assertActiveAdmin } from "./admin-guard";
import { LONG_MAX, decideSchema, requestSubmitSchema } from "./requests";
import { requireAuthRate } from "./auth-rate.server";
import { typedRpc } from "@/lib/typed-rpc";

const id = z.string().uuid();
const reason = z.string().trim().min(1).max(LONG_MAX);

/** Owner withdraws an open request (database checks owner, status and revision). */
export const withdrawRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("requests")])
  .validator((d: unknown) => z.object({ id, reason, revision: z.number().int() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("request_withdraw", {
      _id: data.id,
      _reason: data.reason,
      _expected_revision: data.revision,
    });
    if (error) throw dbError(error.message);
    return { ok: true };
  });

/**
 * Admin decision with extras: approve after adjusting the request (original and change are kept
 * in the thread and decision log), or return it to the requester with a list of missing items.
 */
export const decideRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("requests")])
  .validator((d: unknown) => decideSchema.parse(d))
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "requests:decideRequest");
    const args: {
      _id: string;
      _action: string;
      _reason: string;
      _expected_revision: number;
      _changes?: Record<string, string>;
      _missing?: string[];
    } = {
      _id: data.id,
      _action: data.action,
      _reason: data.reason,
      _expected_revision: data.revision,
    };
    if (data.action === "approve_changes")
      args._changes = Object.fromEntries(
        Object.entries(data.changes).filter((e): e is [string, string] => typeof e[1] === "string"),
      );
    else args._missing = data.missing;
    const { data: res, error } = await typedRpc(context.supabase, "request_decide", args);
    if (error) throw dbError(error.message);
    return res as { status: string; revision: number };
  });

/** Owner edits an open request; the database revalidates the payload. */
export const updateRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("requests")])
  .validator((d: unknown) =>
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

/** Hands the request to the governance committee pipeline; the database adds the "Sent to committee" thread entry. */
export const sendRequestToCommittee = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("requests"), featureGuard("governance_committee")])
  .validator((d: unknown) => z.object({ id, reason }).parse(d))
  .handler(async ({ data, context }) => {
    await assertActiveAdmin(context, "request_committee");
    const { error } = await typedRpc(context.supabase, "gov_item_from_request", {
      _request: data.id,
      _note: data.reason.slice(0, LONG_MAX),
    });
    if (error) throw dbError(error.message);
    return { ok: true };
  });

export interface RequestCommitteeStatus {
  ref: number;
  status: string;
  meetingTitle: string | null;
  meetsAt: string | null;
  outcome: string | null;
  decidedAt: string | null;
  rationale: string | null;
  appliedAt: string | null;
}

/**
 * Committee progress for one request. The caller must be able to read the request (RLS as the
 * caller); only then are the matching committee items read with the service role, projecting the
 * item status, meeting title/date and the latest public decision (never votes or members).
 */
export const getRequestCommittee = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("requests")])
  .validator((d: unknown) => z.object({ id }).parse(d))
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
      .from("gov_items")
      .select(
        "ref,status,gov_meetings(title,scheduled_at),gov_decisions(outcome,decision,decided_at,applied_at,is_public)",
      )
      .eq("request_id", data.id)
      .order("submitted_at", { ascending: true })
      .limit(20);
    if (e2) throw dbError(e2.message);
    return (rows ?? []).map((r) => {
      const latest = [...(r.gov_decisions ?? [])]
        .filter((d) => d.is_public)
        .sort((x, y) => y.decided_at.localeCompare(x.decided_at))[0];
      return {
        ref: r.ref,
        status: r.status,
        meetingTitle: r.gov_meetings?.title ?? null,
        meetsAt: r.gov_meetings?.scheduled_at ?? null,
        outcome: latest?.outcome ?? null,
        decidedAt: latest?.decided_at ?? null,
        rationale: latest?.decision ?? null,
        appliedAt: latest?.applied_at ?? null,
      };
    });
  });
