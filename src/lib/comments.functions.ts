import { typedRpc } from "./typed-rpc";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { validateCommentBody, validateHideReason } from "./comments";

export interface ItemComment {
  id: string;
  itemId: string;
  userId: string;
  author: string;
  body: string;
  parentId: string | null;
  createdAt: string;
  editedAt: string | null;
  hiddenBy: string | null;
  hiddenReason: string | null;
}

type CommentRow = {
  id: string;
  item_id: string;
  user_id: string;
  body: string;
  parent_id: string | null;
  created_at: string;
  edited_at: string | null;
  hidden_by: string | null;
  hidden_reason: string | null;
};

const idSchema = z.string().max(80);

/** Signed-in users read visible comments; names come from the server-side
 *  author resolver, never emails. */
export const listItemComments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("discussion")])
  .inputValidator((data: unknown) => z.object({ itemId: idSchema }).parse(data))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("item_comments")
      .select("id,item_id,user_id,body,parent_id,created_at,edited_at,hidden_by,hidden_reason")
      .eq("item_id", data.itemId)
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) throw new Error("Unable to load discussion");
    // Keep the newest 500 when a thread is very long, shown oldest first.
    const list = ((rows ?? []) as unknown as CommentRow[]).reverse();
    const ids = [...new Set(list.map((r) => r.user_id))];
    const names = new Map<string, string>();
    // Resolve display names without exposing emails: local part only.
    if (ids.length) {
      const { data: users } = await typedRpc(context.supabase, "comment_authors", { _ids: ids });
      for (const u of (users ?? []) as { user_id: string; display_name: string }[]) {
        names.set(u.user_id, u.display_name);
      }
    }
    return list.map((r): ItemComment => ({
      id: r.id,
      itemId: r.item_id,
      userId: r.user_id,
      author: names.get(r.user_id) ?? "Member",
      body: r.body,
      parentId: r.parent_id,
      createdAt: r.created_at,
      editedAt: r.edited_at,
      hiddenBy: r.hidden_by,
      hiddenReason: r.hidden_reason,
    }));
  });

export const addItemComment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("discussion")])
  .inputValidator((data: unknown) =>
    z
      .object({
        itemId: idSchema,
        body: z.string().max(4000),
        parentId: z.string().uuid().nullish(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const v = validateCommentBody(data.body);
    if (!v.ok) throw new Error(v.error);
    const { data: id, error } = await typedRpc(context.supabase, "item_comment_add", {
      _item_id: data.itemId,
      _body: v.body,
      ...(data.parentId ? { _parent_id: data.parentId } : {}),
    });
    if (error) throw new Error(friendlyCommentError(error.message));
    return { id: id as string };
  });

export const editItemComment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("discussion")])
  .inputValidator((data: unknown) =>
    z.object({ id: z.string().uuid(), body: z.string().max(4000) }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const v = validateCommentBody(data.body);
    if (!v.ok) throw new Error(v.error);
    const { error } = await typedRpc(context.supabase, "item_comment_edit", {
      _id: data.id,
      _body: v.body,
    });
    if (error) throw new Error(friendlyCommentError(error.message));
    return { ok: true };
  });

export const hideItemComment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("discussion")])
  .inputValidator((data: unknown) =>
    z.object({ id: z.string().uuid(), reason: z.string().max(400) }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const v = validateHideReason(data.reason);
    if (!v.ok) throw new Error(v.error);
    const { error } = await typedRpc(context.supabase, "item_comment_hide", {
      _id: data.id,
      _reason: v.reason,
    });
    if (error) throw new Error(friendlyCommentError(error.message));
    return { ok: true };
  });

export const unhideItemComment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("discussion")])
  .inputValidator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const { error } = await typedRpc(context.supabase, "item_comment_unhide", { _id: data.id });
    if (error) throw new Error(friendlyCommentError(error.message));
    return { ok: true };
  });

function friendlyCommentError(message: string): string {
  if (message.includes("rate limit")) return "Slow down — 10 comments per hour at most.";
  if (message.includes("edit window")) return "The 15-minute edit window has closed.";
  if (message.includes("admins only")) return "Admins only.";
  if (message.includes("sign in")) return "Sign in to join the discussion.";
  if (message.includes("invalid reply target")) return "That comment can no longer be replied to.";
  return "The discussion action failed. Please try again.";
}
