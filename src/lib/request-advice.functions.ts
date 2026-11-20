import { createServerFn } from "@tanstack/react-start";
import { typedRpc } from "./typed-rpc";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { EXTRA_MAX, type AdviceDraft, type RequestAdvice } from "./request-advice";

type Out = { ok: true; advice: RequestAdvice } | { ok: false; error: string };
const requestId = z
  .string()
  .min(8)
  .max(80)
  .regex(/^[\w-]+$/);
const extra = z.string().max(EXTRA_MAX).optional();

/**
 * Advisory AI opinion on a saved technology request: radar fit plus best quadrant/ring.
 * Available to the requester and admins (anyone `can_access_request` allows).
 * Never stored and never changes the request — the admin decision stays human.
 */
export const adviseOnRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_classify")])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), requestId, extra }).parse(d))
  .handler(async ({ data, context }): Promise<Out> => {
    const { data: allowed } = await typedRpc(context.supabase, "can_access_request", {
      _id: data.id,
      _uid: context.userId,
    });
    if (!allowed) return { ok: false, error: "Not allowed" };
    const { data: req } = await context.supabase
      .from("technology_requests")
      .select("kind, payload")
      .eq("id", data.id)
      .maybeSingle();
    if (!req) return { ok: false, error: "Request not found" };
    const p = (req.payload ?? {}) as Record<string, unknown>;
    const s = (k: string) => String(p[k] ?? "");
    const draft: AdviceDraft = {
      kind: req.kind === "add" ? "add" : "move",
      name: s("name"),
      quadrant: s("quadrant"),
      ring: s("ring"),
      fromRing: s("fromRing"),
      description: s("description"),
      opportunities: s("opportunities"),
      reason: s("reason"),
      extra: data.extra ?? "",
    };
    const { runAdvice } = await import("./request-advice.server");
    return runAdvice(context.supabase as never, context.userId, data.requestId, draft);
  });

/**
 * Advisory AI opinion on an unsaved draft (new/edit request form or Add technology form).
 * Signed-in role holders only; nothing is stored.
 */
export const adviseOnDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_classify")])
  .inputValidator((d: unknown) =>
    z
      .object({
        requestId,
        draft: z.object({
          kind: z.enum(["add", "move"]),
          name: z.string().trim().min(1).max(120),
          quadrant: z.string().max(80),
          ring: z.string().max(20),
          fromRing: z.string().max(20).optional(),
          description: z.string().max(4000).optional(),
          opportunities: z.string().max(4000).optional(),
          reason: z.string().max(4000).optional(),
          extra,
        }),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<Out> => {
    const { data: roles } = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId)
      .limit(1);
    if (!roles?.length) return { ok: false, error: "Not allowed" };
    const { runAdvice } = await import("./request-advice.server");
    return runAdvice(
      context.supabase as never,
      context.userId,
      data.requestId,
      data.draft as AdviceDraft,
    );
  });
