import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { requireAuthRate } from "./auth-rate.server";
import { assertActiveAdmin } from "./admin-guard";
import { PERIOD_RE, quarterStarted, type QuarterlyReport } from "./quarterly-report";

/**
 * Quarterly management report (Settings › Reports and the team dashboard), under the existing
 * "Reports & activity" switch. Generated on demand by active admins and editors with their own
 * session (RLS applies); the PDF is drawn in the browser. The optional schedule is admin-only and
 * lives in staged SQL (drizzle/migrations/0153_quarterly_report_schedule.sql): until it is applied the
 * schedule reads as "not installed" and nothing can be switched on.
 */

const periodInput = (d: unknown) =>
  z
    .object({ period: z.string().regex(PERIOD_RE) })
    .strict()
    .parse(d);

async function mayGenerate(db: SupabaseClient, userId: string): Promise<boolean> {
  const [admin, editor] = await Promise.all([
    db.rpc("is_active_admin", { _user_id: userId }),
    db.rpc("can_edit_items", { _user_id: userId }),
  ]);
  return admin.data === true || editor.data === true;
}

export const getQuarterlyReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("reports_activity")])
  .validator(periodInput)
  .handler(async ({ data, context }): Promise<QuarterlyReport> => {
    await requireAuthRate(context.userId, "reports:getQuarterlyReport");
    const db: SupabaseClient = context.supabase;
    if (!(await mayGenerate(db, context.userId)))
      throw new Error("permission_denied: Only editors and admins can create this report.");
    if (!quarterStarted(data.period))
      throw new Error("invalid_period: That quarter has not started.");
    const { loadQuarterlyReport } = await import("./quarterly-report.server");
    return loadQuarterlyReport(db, data.period);
  });

export interface QuarterlySchedule {
  installed: boolean;
  enabled: boolean;
  recipients: string[];
  updatedAt: string | null;
}
const notInstalled: QuarterlySchedule = {
  installed: false,
  enabled: false,
  recipients: [],
  updatedAt: null,
};
const missing = (code?: string) => code === "PGRST202" || code === "42883";
function toSchedule(v: unknown): QuarterlySchedule {
  const r = (v ?? {}) as { enabled?: unknown; recipients?: unknown; updated_at?: unknown };
  return {
    installed: true,
    enabled: r.enabled === true,
    recipients: Array.isArray(r.recipients) ? r.recipients.map(String) : [],
    updatedAt: typeof r.updated_at === "string" ? r.updated_at : null,
  };
}

export const getQuarterlyReportSchedule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("reports_activity")])
  .handler(async ({ context }): Promise<QuarterlySchedule> => {
    await requireAuthRate(context.userId, "reports:getQuarterlyReportSchedule");
    const db = await assertActiveAdmin(context, "quarterly_report.schedule.read");
    const { data, error } = await db.rpc("quarterly_report_schedule_get");
    if (error) {
      if (missing(error.code)) return notInstalled;
      throw new Error("The report schedule could not be loaded.");
    }
    return toSchedule(data);
  });

const EMAIL = z.string().trim().toLowerCase().max(254).email();

export const saveQuarterlyReportSchedule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("reports_activity")])
  .validator((d: unknown) =>
    z
      .object({ enabled: z.boolean(), recipients: z.array(EMAIL).max(25) })
      .strict()
      .refine((v) => !v.enabled || v.recipients.length > 0, {
        message: "Add at least one recipient before switching the schedule on.",
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<QuarterlySchedule> => {
    await requireAuthRate(context.userId, "reports:saveQuarterlyReportSchedule");
    const db = await assertActiveAdmin(context, "quarterly_report.schedule.save");
    const { data: saved, error } = await db.rpc("quarterly_report_schedule_save", {
      _enabled: data.enabled,
      _recipients: [...new Set(data.recipients)],
    });
    if (error) {
      if (missing(error.code))
        throw new Error("not_installed: The report schedule is awaiting database approval.");
      throw new Error(error.message || "The report schedule could not be saved.");
    }
    return toSchedule(saved);
  });
