import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";

/** Overdue requests: in-app reminder to the assigned reviewers (or their backup) or admins. */
export const escalateOverdueRequests = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("request_sla")])
  .handler(async ({ context }) => {
    const { requireAuthRate } = await import("./auth-rate.server");
    await requireAuthRate(context.userId, "requests:escalateOverdueRequests");
    const { data, error } = await (context.supabase as SupabaseClient).rpc(
      "request_escalate_overdue",
    );
    if (error) return { notified: 0 };
    return { notified: Number(data ?? 0) };
  });

export interface CleanupResult {
  general: Record<string, number | boolean>;
  security_events: Record<string, number | string | boolean>;
  monitoring: Record<string, number | string | boolean>;
  change_log_over_2_years: number;
  dry_run: boolean;
}

/** Preview (deletes nothing) or run the retention cleanup; admins only (checked in the database). */
export const dataCleanup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ run: z.boolean() }).strict().parse(d))
  .handler(async ({ data, context }): Promise<CleanupResult> => {
    const { requireAuthRate } = await import("./auth-rate.server");
    await requireAuthRate(context.userId, "maintenance:dataCleanup");
    const { data: out, error } = await (context.supabase as SupabaseClient).rpc("data_cleanup", {
      _dry_run: !data.run,
    });
    if (error)
      throw new Error(
        error.message.includes("not_authorized") ? "Admins only." : "Cleanup failed.",
      );
    return out as CleanupResult;
  });
