import { createServerFn } from "@tanstack/react-start";
import { typedRpc, type RpcName, type RpcArgsParam } from "./typed-rpc";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { assertActiveAdmin } from "./admin-guard";
import { safeDbMessage } from "./safe-db-error";
import {
  mapEvent,
  securityRangeSchema,
  securitySearchSchema,
  type SecurityEvent,
  type SecuritySummary,
} from "./security-audit";

type Ctx = { supabase: SupabaseClient; userId: string };
const rpc = <F extends RpcName>(ctx: Ctx, fn: F, ...args: RpcArgsParam<F>) =>
  typedRpc(ctx.supabase, fn, ...args);
async function call<F extends RpcName>(ctx: Ctx, fn: F, ...args: RpcArgsParam<F>) {
  const { data, error } = await rpc(ctx, fn, ...args);
  if (error) {
    const msg = safeDbMessage(error.message, "security");
    throw new Error(msg === "not_authorized" ? "You do not have access to security events." : msg);
  }
  return data;
}

// Every function re-checks access in the database (`security_require` / admin checks).
const base = [requireSupabaseAuth, featureGuard("security_audit")] as const;

export const getSecurityAccess = createServerFn({ method: "GET" })
  .middleware([...base])
  .handler(async ({ context }) => {
    const allowed = Boolean((await rpc(context, "security_access")).data);
    const admin =
      allowed &&
      Boolean((await rpc(context, "is_active_admin", { _user_id: context.userId })).data);
    return { allowed, admin };
  });

export const getSecuritySummary = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) => securityRangeSchema.parse(d ?? {}))
  .handler(async ({ data, context }) => {
    return (await call(context, "security_summary", {
      _from: data.from ?? null,
      _to: data.to ?? null,
    })) as unknown as SecuritySummary;
  });

export const searchSecurityEvents = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) => securitySearchSchema.parse(d ?? {}))
  .handler(async ({ data, context }): Promise<{ events: SecurityEvent[]; total: number }> => {
    const rows = await call(context, "security_events_search", {
      _from: data.from ?? null,
      _to: data.to ?? null,
      _categories: data.categories?.length ? data.categories : null,
      _severities: data.severities?.length ? data.severities : null,
      _user: data.userId ?? null,
      _resource: data.resource || null,
      _q: data.q || null,
      _event_id: data.eventId ?? null,
      _limit: data.limit,
      _offset: data.offset,
    });
    const list = rows ?? [];
    return { events: list.map(mapEvent), total: Number(list[0]?.["total"] ?? 0) };
  });

export const listSecurityViewers = createServerFn({ method: "GET" })
  .middleware([...base])
  .handler(async ({ context }) => {
    await assertActiveAdmin(context, "security_viewers");
    const rows = await call(context, "security_viewers_list");
    return (rows ?? []).map((r) => ({
      userId: r.user_id,
      email: r.email,
      grantedAt: r.granted_at,
    }));
  });

export const setSecurityViewer = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z.object({ userId: z.string().uuid(), grant: z.boolean() }).strict().parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertActiveAdmin(context, "security_viewers");
    await call(context, "security_viewer_set", { _user: data.userId, _grant: data.grant });
    return { ok: true };
  });
