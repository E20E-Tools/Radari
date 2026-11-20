import { createServerFn } from "@tanstack/react-start";
import { typedRpc } from "./typed-rpc";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { dbError } from "./safe-db-error";
import { DEFAULT_SLA, SLA_BOUNDS, parseSla, type SlaTargets } from "./request-sla";

/** Response-time targets for every signed-in reader; falls back to defaults if not installed yet. */
export const getRequestSla = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("request_sla")])
  .handler(async ({ context }): Promise<SlaTargets> => {
    const { data, error } = await typedRpc(context.supabase, "request_sla_get");
    if (error) return DEFAULT_SLA;
    return parseSla(data) ?? DEFAULT_SLA;
  });

const int = (k: keyof SlaTargets) => z.number().int().min(SLA_BOUNDS[k][0]).max(SLA_BOUNDS[k][1]);
const schema = z.object({
  submitted: int("submitted"),
  inReview: int("inReview"),
  committee: int("committee"),
  dueSoon: int("dueSoon"),
});

/** Admin-only save; the database re-checks role, MFA, bounds and audits the change. */
export const saveRequestSla = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("request_sla")])
  .inputValidator((input: unknown) => schema.parse(input))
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
