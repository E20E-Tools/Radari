import { typedRpc } from "./typed-rpc";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertActiveAdmin } from "./admin-guard";

export const getEvaluationReminder = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = await assertActiveAdmin(context, "evaluation_reminder");
    const { data, error } = await typedRpc(db, "evaluation_reminder_config");
    if (error) throw new Error("Reminder settings unavailable");
    return data as unknown as {
      staleDays: number;
      deliveryReleased: boolean;
      lastRun: { at: string; result: { recipients: number; month: string; email: string } } | null;
    };
  });
export const previewEvaluationReminder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) =>
    z.object({ days: z.number().int().min(30).max(730) }).parse(value),
  )
  .handler(async ({ data, context }) => {
    const db = await assertActiveAdmin(context, "evaluation_reminder_preview");
    const { data: result, error } = await typedRpc(db, "evaluation_reminder_preview", {
      _days: data.days,
    });
    if (error) throw new Error("Preview unavailable; nothing was sent");
    return result as unknown as Array<{
      userId: string;
      label: string;
      items: Array<{ id: string; name: string; reason: string }>;
    }>;
  });
export const saveEvaluationReminder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) =>
    z
      .object({
        days: z.number().int().min(30).max(730),
        reason: z.string().trim().min(5).max(1000),
      })
      .parse(value),
  )
  .handler(async ({ data, context }) => {
    const db = await assertActiveAdmin(context, "evaluation_reminder_save");
    const { error } = await typedRpc(db, "evaluation_reminder_save", {
      _days: data.days,
      _reason: data.reason,
    });
    if (error) throw new Error("Could not save reminder settings");
    return { ok: true };
  });
