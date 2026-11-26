import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { assertActiveAdmin } from "./admin-guard";
import { isMissingFunction } from "./ai-suggest-accept";
import { exitPlanErrorText, type TrackedPlan } from "./exit-plan-tracking";

/**
 * Tracked exit plans. Every call goes through the staged permission-checked database functions
 * (`exit_plan_*`); this layer only validates shapes, rate-limits writes and turns refusals into
 * plain text. Until the schema is applied the read reports `pending` instead of an error.
 */
const itemId = z.string().min(1).max(80);
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .or(z.literal(""));
const reason = z.string().trim().max(1000);

export type ExitPlanRead =
  | { pending: true }
  | { pending: false; denied: true }
  | { pending: false; denied?: false; plan: TrackedPlan | null };

export const getExitPlan = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("exit_plan_tracking")])
  .validator((d: unknown) => z.object({ itemId }).strict().parse(d))
  .handler(async ({ data, context }): Promise<ExitPlanRead> => {
    const { data: plan, error } = await (context.supabase as SupabaseClient).rpc("exit_plan_get", {
      _item: data.itemId,
    });
    if (isMissingFunction(error)) return { pending: true };
    // Signed-in people without a team role cannot read plans; show nothing rather than an error.
    if (error && /not_authorized/.test(error.message)) return { pending: false, denied: true };
    if (error) throw new Error(exitPlanErrorText(error.message));
    return { pending: false, plan: (plan ?? null) as TrackedPlan | null };
  });

export const openExitPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("exit_plan_tracking")])
  .validator((d: unknown) => z.object({ itemId, reason }).strict().parse(d))
  .handler(async ({ data, context }) => {
    const { requireAuthRate } = await import("./auth-rate.server");
    await requireAuthRate(context.userId, "exitPlan:openExitPlan");
    const { error } = await (context.supabase as SupabaseClient).rpc("exit_plan_open", {
      _item: data.itemId,
      _reason: data.reason,
    });
    if (error) throw new Error(exitPlanErrorText(error.message));
    return { ok: true };
  });

export const saveExitPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("exit_plan_tracking")])
  .validator((d: unknown) =>
    z
      .object({
        planId: z.string().uuid(),
        revision: z.number().int().min(1),
        reason,
        patch: z
          .object({
            owner_user_id: z.string().uuid().or(z.literal("")),
            replacement_id: z.string().max(80),
            target_date: day,
            status: z.enum(["active", "completed", "cancelled"]),
            note: z.string().max(2000),
          })
          .partial()
          .strict(),
      })
      .strict()
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { requireAuthRate } = await import("./auth-rate.server");
    await requireAuthRate(context.userId, "exitPlan:saveExitPlan");
    const { data: revision, error } = await (context.supabase as SupabaseClient).rpc(
      "exit_plan_save",
      {
        _plan: data.planId,
        _p: data.patch,
        _expected_revision: data.revision,
        _reason: data.reason,
      },
    );
    if (error) throw new Error(exitPlanErrorText(error.message));
    return { revision: revision as number };
  });

export const saveExitPlanStep = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("exit_plan_tracking")])
  .validator((d: unknown) =>
    z
      .object({
        planId: z.string().uuid(),
        stepId: z.string().uuid().nullable(),
        revision: z.number().int().min(1),
        patch: z
          .object({
            title: z.string().trim().min(1).max(200),
            due_date: day,
            done: z.boolean(),
            remove: z.literal(true),
          })
          .partial()
          .strict(),
      })
      .strict()
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { requireAuthRate } = await import("./auth-rate.server");
    await requireAuthRate(context.userId, "exitPlan:saveExitPlanStep");
    const { data: revision, error } = await (context.supabase as SupabaseClient).rpc(
      "exit_plan_step_save",
      {
        _plan: data.planId,
        _step: data.stepId,
        _p: data.patch,
        _expected_revision: data.revision,
      },
    );
    if (error) throw new Error(exitPlanErrorText(error.message));
    return { revision: revision as number };
  });

export interface ExitPlanReminderPreview {
  deliveryReleased: boolean;
  enabled: boolean;
  reminders: Array<{
    planId: string;
    itemId: string;
    name: string;
    userId: string;
    dueSteps: number;
    overdueSteps: number;
    targetPassed: boolean;
  }>;
}
/** Admin preview of this week's reminders; read-only, sends nothing. */
export const previewExitPlanReminders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ExitPlanReminderPreview | { pending: true }> => {
    const db = await assertActiveAdmin(context, "exit_plan_reminder_preview");
    const { data, error } = await db.rpc("exit_plan_reminder_preview");
    if (isMissingFunction(error)) return { pending: true };
    if (error) throw new Error("Reminder preview unavailable; nothing was sent");
    return data as ExitPlanReminderPreview;
  });
