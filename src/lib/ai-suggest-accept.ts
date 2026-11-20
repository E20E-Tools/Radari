import { typedRpc } from "./typed-rpc";
import type { SupabaseClient } from "@supabase/supabase-js";

export type AcceptInput = {
  suggestionId: string;
  key: string;
  kind: "add" | "move";
  itemId: string;
  payload: Record<string, string>;
};
export type AcceptResult = { ok: true; requestId: string } | { ok: false; error: string };

/** True when the error means the atomic accept function is not installed yet (pending migration). */
export function isMissingFunction(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST202" ||
    error.code === "42883" ||
    /could not find the function/i.test(error.message ?? "")
  );
}

/**
 * Accept one AI suggestion item by opening a normal request. Uses the atomic database
 * function (request + link + acceptance in one transaction, idempotent on retry). Until that
 * migration is installed, falls back to the previous two-step path, but derives the moved
 * technology's real quadrant/name and reports a failed acceptance instead of hiding it.
 * Never edits radar items: the request still follows the approval/publication workflow.
 */
export async function acceptSuggestionItem(
  supabase: SupabaseClient,
  input: AcceptInput,
): Promise<AcceptResult> {
  const atomic = await typedRpc(supabase, "ai_suggestion_accept_item", {
    _id: input.suggestionId,
    _item_key: input.key,
    _kind: input.kind,
    _item_id: input.itemId,
    _payload: input.payload,
  });
  if (!atomic.error) return { ok: true, requestId: String(atomic.data) };
  if (!isMissingFunction(atomic.error)) return { ok: false, error: atomic.error.message };

  let payload: Record<string, string> = {
    ...input.payload,
    requesterName: "AI Suggest",
    department: "AI Suggest",
  };
  if (input.kind === "move") {
    const { data: row } = await supabase
      .from("radar_items")
      .select("data")
      .eq("id", input.itemId)
      .maybeSingle();
    const cur = (row?.data ?? null) as { name?: string; quadrant?: string } | null;
    if (!cur?.quadrant) return { ok: false, error: "Technology not found" };
    payload = { ...payload, name: cur.name ?? input.itemId, quadrant: cur.quadrant };
  }
  const { data: requestId, error } = await typedRpc(supabase, "submit_technology_request", {
    _kind: input.kind,
    _item_id: input.itemId,
    _payload: payload,
  });
  if (error) return { ok: false, error: error.message };
  const review = await typedRpc(supabase, "ai_suggestion_review_item", {
    _id: input.suggestionId,
    _item_key: input.key,
    _status: "accepted",
  });
  if (review.error)
    return {
      ok: false,
      error: `Request ${String(requestId)} was opened, but the suggestion could not be marked accepted: ${review.error.message}`,
    };
  return { ok: true, requestId: String(requestId) };
}
