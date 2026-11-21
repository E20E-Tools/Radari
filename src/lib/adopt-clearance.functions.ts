import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Cybersecurity clearance before Adopt (see migration 0131 for the enforced rule). */
export interface AdoptClearance {
  id: string;
  approvedAt: string;
  approvedBy: string;
  note: string;
  mine: boolean;
}
export interface AdoptClearanceState {
  clearance: AdoptClearance | null;
  canClear: boolean;
}

const target = z
  .object({
    itemId: z.string().min(1).max(120).optional(),
    requestId: z.string().uuid().optional(),
  })
  .strict()
  .refine((t) => !!t.itemId !== !!t.requestId, "Choose a technology or a request.");

type Row = { id: string; approved_by: string; approved_at: string; note: string };

const FRIENDLY: Record<string, string> = {
  cyber_approver_only: "Only a Cybersecurity approver can clear a technology for Adopt.",
  already_in_adopt: "This technology is already in Adopt.",
  not_an_adopt_request: "This request does not ask for Adopt.",
  request_closed: "This request is already closed.",
};
const friendly = (message: string, fallback: string) =>
  Object.entries(FRIENDLY).find(([k]) => message.includes(k))?.[1] ?? fallback;

export const getAdoptClearance = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => target.parse(d))
  .handler(async ({ data, context }): Promise<AdoptClearanceState> => {
    const db = context.supabase as SupabaseClient;
    const q = db
      .from("adopt_clearances")
      .select("id,approved_by,approved_at,note")
      .is("used_at", null)
      .gt("approved_at", new Date(Date.now() - 90 * 86_400_000).toISOString())
      .order("approved_at", { ascending: false })
      .limit(1);
    const [{ data: rows, error }, cyber] = await Promise.all([
      data.itemId ? q.eq("item_id", data.itemId) : q.eq("request_id", data.requestId!),
      db.rpc("is_cyber_approver", { _uid: context.userId }),
    ]);
    if (error) throw new Error("Could not load the cybersecurity clearance.");
    const row = (rows ?? [])[0] as Row | undefined;
    let approvedBy = "A Cybersecurity approver";
    if (row) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: u } = await supabaseAdmin.auth.admin.getUserById(row.approved_by);
      // Only the name part of the address, as elsewhere for people other than yourself.
      if (u?.user?.email) approvedBy = u.user.email.split("@")[0]!;
    }
    return {
      clearance: row
        ? {
            id: row.id,
            approvedAt: row.approved_at,
            approvedBy,
            note: row.note,
            mine: row.approved_by === context.userId,
          }
        : null,
      canClear: cyber.data === true,
    };
  });

export const grantAdoptClearance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        itemId: z.string().min(1).max(120).optional(),
        requestId: z.string().uuid().optional(),
        note: z
          .string()
          .trim()
          .min(10, "Write what was checked (at least 10 characters).")
          .max(1000),
      })
      .strict()
      .refine((t) => !!t.itemId !== !!t.requestId)
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { requireAuthRate } = await import("./auth-rate.server");
    await requireAuthRate(context.userId, "technology:grantAdoptClearance");
    const { error } = await (context.supabase as SupabaseClient).rpc("adopt_clearance_grant", {
      _item: data.itemId ?? null,
      _request: data.requestId ?? null,
      _note: data.note,
    });
    if (error) throw new Error(friendly(error.message, "Could not record the clearance."));
    return { ok: true };
  });

export const withdrawAdoptClearance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).strict().parse(d))
  .handler(async ({ data, context }) => {
    const { requireAuthRate } = await import("./auth-rate.server");
    await requireAuthRate(context.userId, "technology:withdrawAdoptClearance");
    const { error } = await (context.supabase as SupabaseClient).rpc("adopt_clearance_withdraw", {
      _id: data.id,
    });
    if (error) throw new Error("Could not withdraw the clearance.");
    return { ok: true };
  });
