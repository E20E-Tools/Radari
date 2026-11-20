import { requireAuthRate } from "./auth-rate.server";
import { featureGuard } from "./features.functions";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { fullCsv } from "./full-csv";

export const downloadFullCsv = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("reports_activity")])
  .handler(async ({ context }) => {
    await requireAuthRate(context.userId, "reports:downloadFullCsv");
    const checks = await Promise.all(
      (["admin", "editor", "viewer"] as const).map((_role) =>
        context.supabase.rpc("has_role", { _user_id: context.userId, _role }),
      ),
    );
    if (checks.some((r) => r.error) || !checks.some((r) => r.data === true))
      throw new Error("forbidden");
    const rows: Record<string, unknown>[] = [];
    for (let start = 0; ; start += 1000) {
      const { data, error } = await context.supabase
        .from("radar_items")
        .select("*")
        .order("id")
        .range(start, start + 999);
      if (error) throw error;
      rows.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    const { toStatusDateMap } = await import("./item-status");
    const { data: dateRows } = await context.supabase.rpc("radar_item_status_dates");
    return fullCsv(rows, toStatusDateMap(dateRows));
  });
