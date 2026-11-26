import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { requireAuthRate } from "./auth-rate.server";
import { checkSources, ECOSYSTEMS, LIFECYCLE_COLUMNS, type LifecycleRow } from "./lifecycle";

/**
 * Technology page lifecycle data (switch `lifecycle_data`). Reads run under the caller's own
 * session (row-level security: signed-in role holders); the only write is the lookup sources,
 * through the audited `lifecycle_set_sources` definer function that re-checks who may edit.
 * Fetched facts are written by the scheduled job only.
 */
const itemId = z.string().trim().min(1).max(200);
const opt = (max: number) => z.string().max(max).nullable().optional();
const untyped = (db: unknown) => db as SupabaseClient;

export const getLifecycle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("lifecycle_data")])
  .validator((d: unknown) => z.object({ itemId }).parse(d))
  .handler(async ({ data, context }) => {
    const db = untyped(context.supabase);
    const [row, can] = await Promise.all([
      db
        .from("technology_lifecycle")
        .select(LIFECYCLE_COLUMNS)
        .eq("item_id", data.itemId)
        .maybeSingle(),
      db.rpc("lifecycle_can_edit", { _item: data.itemId }),
    ]);
    if (row.error) return { ok: false as const, error: "Lifecycle data is not available yet." };
    return {
      ok: true as const,
      row: (row.data as LifecycleRow | null) ?? null,
      canEdit: can.data === true,
    };
  });

export const saveLifecycleSources = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("lifecycle_data")])
  .validator((d: unknown) =>
    z
      .object({
        itemId,
        eolProduct: opt(80),
        eolCycle: opt(40),
        ecosystem: z.enum(ECOSYSTEMS).nullable().optional(),
        packageName: opt(214),
        releaseNotesUrl: opt(500),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "lifecycle:saveLifecycleSources");
    const checked = checkSources(data);
    if (!checked.ok) return { ok: false as const, error: checked.error };
    const v = checked.value;
    const { error } = await untyped(context.supabase).rpc("lifecycle_set_sources", {
      _item: data.itemId,
      _eol_product: v.eolProduct,
      _eol_cycle: v.eolCycle,
      _ecosystem: v.ecosystem,
      _package: v.packageName,
      _release_notes: v.releaseNotesUrl,
    });
    if (error)
      return {
        ok: false as const,
        error: /not_authorized/.test(error.message)
          ? "Only the technology's owner, its section editors and admins can change this."
          : "Could not save. Check the values and try again.",
      };
    return { ok: true as const };
  });
