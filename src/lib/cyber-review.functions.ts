import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Yearly security re-check for Adopt and the Cybersecurity approvers' work list (migration 0136). */
export interface AdoptRecheck {
  at: string;
  outcome: "still_approved" | "concern";
  note: string;
  by: string;
}
export interface AdoptRecheckState {
  lastCheckedAt: string | null;
  due: boolean;
  canCheck: boolean;
  history: AdoptRecheck[];
}
export interface CyberWorklist {
  pending: {
    id: string;
    kind: string;
    item_id: string | null;
    name: string;
    status: string;
    created_at: string;
    cleared: boolean;
  }[];
  expiring: {
    id: string;
    item_id: string | null;
    request_id: string | null;
    name: string;
    expires_at: string;
  }[];
  due: { item_id: string; name: string; quadrant: string; last_checked_at: string | null }[];
  unset: { item_id: string; name: string; ring: string }[];
}

const FRIENDLY: Record<string, string> = {
  cyber_approver_only: "Only a Cybersecurity approver can record a security re-check.",
  not_in_adopt: "Only technologies in Adopt need a yearly re-check.",
  note_too_short: "Write what was checked (at least 10 characters).",
  not_authorized: "Only Cybersecurity approvers and admins can open this list.",
};
const friendly = (m: string, fallback: string) =>
  Object.entries(FRIENDLY).find(([k]) => m.includes(k))?.[1] ?? fallback;

/** Name part of an address only, as elsewhere for people other than yourself. */
async function names(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  await Promise.all(
    [...new Set(ids)].map(async (id) => {
      const { data } = await supabaseAdmin.auth.admin.getUserById(id);
      out.set(id, data?.user?.email?.split("@")[0] ?? "A Cybersecurity approver");
    }),
  );
  return out;
}

export const getAdoptRecheck = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({ itemId: z.string().min(1).max(120) })
      .strict()
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<AdoptRecheckState> => {
    const db = context.supabase as SupabaseClient;
    const [due, rows, cyber] = await Promise.all([
      db.rpc("adopt_security_due", { _days: 365 }),
      db
        .from("adopt_security_reviews")
        .select("reviewed_at,outcome,note,reviewed_by")
        .eq("item_id", data.itemId)
        .order("reviewed_at", { ascending: false })
        .limit(5),
      db.rpc("is_cyber_approver", { _uid: context.userId }),
    ]);
    if (due.error || rows.error) throw new Error("Could not load the security re-check.");
    const mine = (
      (due.data ?? []) as { item_id: string; last_checked_at: string | null; due: boolean }[]
    ).find((r) => r.item_id === data.itemId);
    const list = (rows.data ?? []) as {
      reviewed_at: string;
      outcome: AdoptRecheck["outcome"];
      note: string;
      reviewed_by: string;
    }[];
    const who = await names(list.map((r) => r.reviewed_by));
    return {
      lastCheckedAt: mine?.last_checked_at ?? null,
      due: mine?.due ?? false,
      canCheck: cyber.data === true,
      history: list.map((r) => ({
        at: r.reviewed_at,
        outcome: r.outcome,
        note: r.note,
        by: r.reviewed_by === context.userId ? "You" : (who.get(r.reviewed_by) ?? ""),
      })),
    };
  });

export const addAdoptRecheck = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        itemId: z.string().min(1).max(120),
        outcome: z.enum(["still_approved", "concern"]),
        note: z
          .string()
          .trim()
          .min(10, "Write what was checked (at least 10 characters).")
          .max(2000),
      })
      .strict()
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { requireAuthRate } = await import("./auth-rate.server");
    await requireAuthRate(context.userId, "technology:addAdoptRecheck");
    const { error } = await (context.supabase as SupabaseClient).rpc("adopt_security_review_add", {
      _item: data.itemId,
      _outcome: data.outcome,
      _note: data.note,
    });
    if (error) throw new Error(friendly(error.message, "Could not record the re-check."));
    return { ok: true };
  });

export const getCyberWorklist = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CyberWorklist> => {
    const { data, error } = await (context.supabase as SupabaseClient).rpc("cyber_worklist");
    if (error) throw new Error(friendly(error.message, "Could not load the work list."));
    return data as CyberWorklist;
  });
