import type { SupabaseClient } from "@supabase/supabase-js";
import { committeeStateByRequest, sentToCommittee } from "./requests";
import { dbError } from "./safe-db-error";
import { requestWorkspaceRpc } from "./request-workspace-rpc";
import { featureGuard } from "./features.functions";
import { MAX_LIST_ROWS } from "./pagination";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { reviewRequestSchema, type TechnologyRequest } from "./technology-requests";
import { requestSubmitSchema } from "./requests";
import { typedRpc } from "@/lib/typed-rpc";

export const listTechnologyRequests = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("requests")])
  .inputValidator((input: unknown) => z.object({ review: z.boolean() }).parse(input))
  .handler(async ({ data, context }): Promise<TechnologyRequest[]> => {
    const { data: workspace, error: workspaceError } = await requestWorkspaceRpc(
      context.supabase,
      "request_workspace_access",
    );
    const versioned =
      !workspaceError &&
      !!workspace &&
      typeof workspace === "object" &&
      "installed" in workspace &&
      workspace["installed"] === true;
    if (workspaceError && workspaceError.code !== "PGRST202" && workspaceError.code !== "42883")
      throw new Error("Could not verify request permissions.");
    if (data.review && !versioned) {
      const { data: admin, error } = await context.supabase.rpc("can_edit_items", {
        _user_id: context.userId,
      });
      if (error || !admin) throw new Error("Request reviewers only");
    }
    let query = context.supabase
      .from("technology_requests")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(MAX_LIST_ROWS);
    if (!data.review && !versioned) query = query.eq("user_id", context.userId);
    const { data: rows, error } = await query;
    if (error) throw dbError(error.message);
    const list = (rows ?? []) as unknown as TechnologyRequest[];
    return withCommitteeState(await withReviewStart(context.supabase, list));
  });

/** First reviewer comment of the current round (drives "In review" in the tracker); fail-soft. */
async function withReviewStart(
  supabase: unknown,
  list: TechnologyRequest[],
): Promise<TechnologyRequest[]> {
  if (!list.length) return list;
  const { data, error } = await typedRpc(supabase as SupabaseClient, "request_review_started", {
    _ids: list.map((r) => r.id),
  });
  if (error || !Array.isArray(data)) return list;
  const started = new Map(data.map((m) => [m.request_id, m.started_at]));
  return list.map((r) => ({ ...r, review_started_at: started.get(r.id) ?? null }));
}

export const submitTechnologyRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("requests")])
  .inputValidator((input: unknown) => requestSubmitSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: id, error } = await context.supabase.rpc("submit_technology_request", {
      _kind: data.kind,
      _item_id: data.itemId ?? "",
      _payload: data.payload,
    });
    if (error) throw dbError(error.message);
    return id;
  });

export const reviewTechnologyRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("requests")])
  .inputValidator((input: unknown) => reviewRequestSchema.parse(input))
  .handler(async ({ data, context }) => {
    // Keep the legacy server endpoint, but never expose its retired internal wrapper.
    // request_act validates the authenticated caller and the request revision itself.
    if (data.decision === "approved")
      throw new Error("Approval is decided by an administrator in the requests hub");
    const { data: request, error: readError } = await context.supabase
      .from("technology_requests")
      .select("revision")
      .eq("id", data.id)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!request) throw new Error("Request not found");
    const { error } = await context.supabase.rpc("request_act", {
      _id: data.id,
      _action: data.decision === "rejected" ? "reject" : "needs_info",
      _reason: data.note,
      _expected_revision: request.revision,
    });
    if (error) throw dbError(error.message);
    return { ok: true };
  });

export const replyTechnologyRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("requests")])
  .inputValidator((input: unknown) =>
    z.object({ id: z.string().uuid(), message: z.string().trim().min(1).max(5000) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("reply_technology_request", {
      _id: data.id,
      _message: data.message,
    });
    if (error) throw dbError(error.message);
    return { ok: true };
  });

/**
 * Adds committee progress (status only) to requests the caller could already read under RLS:
 * "pending" while on an agenda, "decided" once that meeting's minutes are final.
 */
async function withCommitteeState(list: TechnologyRequest[]): Promise<TechnologyRequest[]> {
  const sent = list.filter((r) => sentToCommittee(r)).map((r) => r.id);
  if (!sent.length) return list;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: items } = await supabaseAdmin
      .from("committee_agenda_items")
      .select("source_ref,outcome,meeting_id")
      .eq("source_kind", "request")
      .in("source_ref", sent);
    const rows = (items ?? []) as {
      source_ref: string;
      outcome: string | null;
      meeting_id: string;
    }[];
    const meetingIds = [...new Set(rows.map((r) => r.meeting_id))];
    const { data: meetings } = meetingIds.length
      ? await supabaseAdmin.from("committee_meetings").select("id,status").in("id", meetingIds)
      : { data: [] };
    const finalized = new Set(
      ((meetings ?? []) as { id: string; status: string }[])
        .filter((m) => m.status === "finalized")
        .map((m) => m.id),
    );
    const state = committeeStateByRequest(
      rows.map((r) => ({ ref: r.source_ref, decided: finalized.has(r.meeting_id) && !!r.outcome })),
    );
    return list.map((r) => {
      const c = state[r.id];
      return c ? { ...r, committee: c } : r;
    });
  } catch {
    // Committee progress is informational; the list still loads without it.
    return list;
  }
}
