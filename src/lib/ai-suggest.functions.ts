import { typedRpc } from "./typed-rpc";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { isActiveAdminCaller } from "./admin-guard";
import { acceptSuggestionItem } from "./ai-suggest-accept";
import type { SuggestRow } from "./ai-suggest";
import { moveReasonError, parseMoveReason } from "./move-reason";

const keySchema = z.string().trim().min(1).max(300);
const ringSchema = z.enum(["adopt", "trial", "assess", "hold"]);

/** Fields an admin may adjust before approving a suggestion; the request payload schema fills the rest. */
const candidateEditSchema = z.object({
  suggestionId: z.string().uuid(),
  key: keySchema,
  name: z.string().trim().min(1).max(150),
  quadrant: z.string().trim().min(1).max(150),
  ring: ringSchema,
  reason: z.string().trim().min(1).max(5000),
  description: z.string().trim().max(5000).default(""),
});

const moveEditSchema = z.object({
  suggestionId: z.string().uuid(),
  key: keySchema,
  itemId: z.string().min(1).max(200),
  ring: ringSchema,
  // The same three-part reason a person's own move request needs (why now, evidence, what changes).
  reason: z
    .string()
    .trim()
    .min(1)
    .max(5000)
    .refine((r) => !moveReasonError(r), { message: "Explain the move clearly." }),
});

async function requireAdmin(context: unknown): Promise<boolean> {
  return isActiveAdminCaller(context as never, "ai_analyst");
}

/** Editors and admins read the monthly AI suggestions (candidates + ring reviews). */
export const listAiSuggestions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("ai_analyst")])
  .handler(
    async ({
      context,
    }): Promise<{ ok: true; rows: SuggestRow[] } | { ok: false; error: string }> => {
      const { data: canEdit, error: roleError } = await typedRpc(
        context.supabase,
        "can_edit_items",
        {
          _user_id: context.userId,
        },
      );
      if (roleError) return { ok: false, error: roleError.message };
      if (!canEdit) return { ok: false, error: "forbidden" };
      const { data, error } = await context.supabase
        .from("ai_suggestions")
        .select("id,kind,period,status,content,item_status,model,created_at,scheduled")
        .in("kind", ["monthly_candidates", "monthly_ring_review"])
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) return { ok: false, error: error.message };
      return { ok: true, rows: (data ?? []) as unknown as SuggestRow[] };
    },
  );

/** Admin-only: accept or dismiss one suggested item inside a monthly draft. */
export const reviewSuggestItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_analyst")])
  .validator((d: unknown) =>
    z
      .object({
        suggestionId: z.string().uuid(),
        key: keySchema,
        status: z.enum(["accepted", "dismissed"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ ok: true } | { ok: false; error: string }> => {
    if (!(await requireAdmin(context))) return { ok: false, error: "forbidden" };
    const { error } = await typedRpc(context.supabase, "ai_suggestion_review_item", {
      _id: data.suggestionId,
      _item_key: data.key,
      _status: data.status,
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  });

/**
 * Admin-only: approve a new-technology candidate (with optional edits) by opening an
 * "add" request in the regular requests flow, then mark the suggestion accepted.
 */
export const approveSuggestedCandidate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_analyst"), featureGuard("requests")])
  .validator((d: unknown) => candidateEditSchema.parse(d))
  .handler(
    async ({
      data,
      context,
    }): Promise<{ ok: true; requestId: string } | { ok: false; error: string }> => {
      if (!(await requireAdmin(context))) return { ok: false, error: "forbidden" };
      return acceptSuggestionItem(context.supabase, {
        suggestionId: data.suggestionId,
        key: data.key,
        kind: "add",
        itemId: "",
        payload: {
          name: data.name,
          ring: data.ring,
          quadrant: data.quadrant,
          description: data.description || data.reason,
          opportunities: data.reason,
          reason: `AI monthly suggestion: ${data.reason}`,
        },
      });
    },
  );

/**
 * Admin-only: approve a ring-move suggestion (with optional edits) by opening a
 * "move" request in the regular requests flow, then mark the suggestion accepted.
 */
export const approveSuggestedMove = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_analyst"), featureGuard("requests")])
  .validator((d: unknown) => moveEditSchema.parse(d))
  .handler(
    async ({
      data,
      context,
    }): Promise<{ ok: true; requestId: string } | { ok: false; error: string }> => {
      if (!(await requireAdmin(context))) return { ok: false, error: "forbidden" };
      // Name and quadrant are derived from the current technology inside the database.
      return acceptSuggestionItem(context.supabase, {
        suggestionId: data.suggestionId,
        key: data.key,
        kind: "move",
        itemId: data.itemId,
        payload: {
          ring: data.ring,
          description: parseMoveReason(data.reason).why || data.reason,
          opportunities: data.reason,
          reason: data.reason,
        },
      });
    },
  );
