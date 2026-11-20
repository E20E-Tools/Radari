import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertActiveAdmin } from "./admin-guard";
import type { TechnologyPolicy } from "./technology-policy";

/** Absent rehearsal schema must never pretend that new permissions are enforced. */
export const getTechnologyPolicy = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<TechnologyPolicy> => {
    const db: SupabaseClient = context.supabase;
    const { data, error } = await db.rpc("technology_policy_status");
    if (error) {
      if (error.code === "PGRST202" || error.code === "42883")
        return { installed: false, items: [], createQuadrants: [] };
      throw new Error("Could not load technology permissions.");
    }
    return policySchema.parse(data);
  });

const capabilitySchema = z.object({
  itemId: z.string(),
  metadata: z.boolean(),
  cybersecurity: z.boolean(),
  move: z.boolean(),
  delete: z.boolean(),
  quadrants: z.array(z.string()),
  baseline: z.string().nullable(),
  reviewLimit: z.string().nullable(),
  ownerId: z.string().nullable(),
});
const policySchema = z.object({
  installed: z.boolean(),
  items: z.array(capabilitySchema),
  createQuadrants: z.array(z.string()),
});

export const setTechnologyOwner = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({ itemId: z.string().min(1).max(120), ownerId: z.string().uuid().nullable() })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertActiveAdmin(context, "technology.owner_set");
    const { error } = await db.rpc("technology_owner_set", {
      _item: data.itemId,
      _owner: data.ownerId,
    });
    if (error) throw new Error("Could not change technology ownership.");
    return { ok: true };
  });

export const setCybersecurityApprover = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ userId: z.string().uuid(), grant: z.boolean() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertActiveAdmin(context, "technology.cybersecurity_grant");
    const { error } = await db.rpc("technology_cybersecurity_set", {
      _user: data.userId,
      _grant: data.grant,
    });
    if (error) throw new Error("Could not update Cybersecurity Approval permissions.");
    return { ok: true };
  });

export const getTechnologyPermissionAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = await assertActiveAdmin(context, "technology.permissions");
    const { data, error } = await db.from("technology_cybersecurity_grants").select("user_id");
    if (error) throw new Error("Could not load Cybersecurity approvers.");
    return z.array(z.object({ user_id: z.string().uuid() })).parse(data ?? []);
  });
