import { createServerFn } from "@tanstack/react-start";
import { typedRpc } from "./typed-rpc";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { dbError } from "./safe-db-error";
import { DEFAULT_SLA, SLA_BOUNDS, parseSla, type SlaKey, type SlaTargets } from "./request-sla";

/** Response-time targets for every signed-in reader; falls back to defaults if not installed yet. */
export const getRequestSla = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("request_sla")])
  .handler(async ({ context }): Promise<SlaTargets> => {
    const { data, error } = await typedRpc(context.supabase, "request_sla_get");
    if (error) return DEFAULT_SLA;
    return parseSla(data) ?? DEFAULT_SLA;
  });

const int = (k: SlaKey) => z.number().int().min(SLA_BOUNDS[k][0]).max(SLA_BOUNDS[k][1]);
const schema = z.object({
  submitted: int("submitted"),
  inReview: int("inReview"),
  committee: int("committee"),
  dueSoon: int("dueSoon"),
});

/** Admin-only save; the database re-checks role, MFA, bounds and audits the change. */
export const saveRequestSla = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("request_sla")])
  .validator((input: unknown) => schema.parse(input))
  .handler(async ({ data, context }): Promise<SlaTargets> => {
    const { data: saved, error } = await typedRpc(context.supabase, "request_sla_save", {
      _submitted: data.submitted,
      _in_review: data.inReview,
      _committee: data.committee,
      _due_soon: data.dueSoon,
    });
    if (error) throw dbError(error.message);
    return parseSla(saved) ?? data;
  });

const holidayDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const holidayInput = z.object({ day: holidayDay, name: z.string().trim().min(1).max(80) });

/** Admin-only: add a public holiday or rename the one on that day; audited in the database. */
export const savePublicHoliday = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("request_sla")])
  .validator((input: unknown) => holidayInput.parse(input))
  .handler(async ({ data, context }): Promise<SlaTargets> => {
    const { data: saved, error } = await typedRpc(context.supabase, "public_holiday_save", {
      _day: data.day,
      _name: data.name,
    });
    if (error) throw dbError(error.message);
    return parseSla(saved) ?? DEFAULT_SLA;
  });

/** Admin-only: remove the public holiday on that day; audited in the database. */
export const removePublicHoliday = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("request_sla")])
  .validator((input: unknown) => z.object({ day: holidayDay }).parse(input))
  .handler(async ({ data, context }): Promise<SlaTargets> => {
    const { data: saved, error } = await typedRpc(context.supabase, "public_holiday_remove", {
      _day: data.day,
    });
    if (error) throw dbError(error.message);
    return parseSla(saved) ?? DEFAULT_SLA;
  });
