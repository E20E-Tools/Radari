import { typedRpc } from "./typed-rpc";
import { dbError } from "./safe-db-error";
import { featureGuard } from "./features.functions";
import { assertActiveAdmin } from "./admin-guard";
import { requireAuthRate } from "./auth-rate.server";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { actSchema, policySchema, DEFAULT_POLICY, type GovernancePolicy } from "./governance";
import { readAll } from "./read-all";

export interface Assignment {
  request_id: string;
  stage: string;
  reviewer_id: string;
  assigned_at: string;
}
export interface Decision {
  id: number;
  request_id: string;
  round: number;
  stage: string;
  action: string;
  actor_id: string;
  reason: string;
  created_at: string;
}

export const getGovernance = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("requests")])
  .handler(async ({ context }) => {
    const sb = context.supabase;
    const [pol, asg, dec] = await Promise.all([
      sb.from("governance_policy").select("*").maybeSingle(),
      sb.from("request_assignments").select("request_id,stage,reviewer_id,assigned_at"),
      readAll(
        (from, to) =>
          sb
            .from("request_decisions")
            .select("id,request_id,round,stage,action,actor_id,reason,created_at")
            .order("id", { ascending: true })
            .range(from, to),
        5000,
      ),
    ]);
    for (const r of [pol, asg, dec]) if (r.error) throw dbError(r.error.message);
    return {
      policy: (pol.data ?? DEFAULT_POLICY) as unknown as GovernancePolicy,
      assignments: (asg.data ?? []) as Assignment[],
      decisions: (dec.data ?? []) as unknown as Decision[],
    };
  });

export const actOnRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("requests")])
  .validator((input: unknown) => actSchema.parse(input))
  .handler(async ({ data, context }) => {
    const args: {
      _id: string;
      _action: string;
      _reason: string;
      _expected_revision?: number;
      _assignee?: string;
      _financial?: boolean;
    } = { _id: data.id, _action: data.action, _reason: data.reason };
    if (data.expectedRevision != null) args._expected_revision = data.expectedRevision;
    if (data.assignee) args._assignee = data.assignee;
    if (data.financial != null) args._financial = data.financial;
    const { data: res, error } = await typedRpc(context.supabase, "request_act", args);
    if (error) throw dbError(error.message);
    return res as {
      status: string;
      stage: string;
      revision: number;
      votes: number;
      quorum: number;
    };
  });

export const saveGovernancePolicy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => policySchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "governance:saveGovernancePolicy");
    await assertActiveAdmin(context, "governance_policy");
    const { error } = await typedRpc(context.supabase, "governance_policy_save", {
      _quorum: data.quorum,
      _allow_self_approval: data.allow_self_approval,
      _allow_reopen: data.allow_reopen,
      _financial_default: data.financial_default,
      _sla_days: data.sla_days,
    });
    if (error) throw dbError(error.message);
    return { ok: true };
  });

export const listReviewers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("requests")])
  .handler(async ({ context }) => {
    const { data, error } = await typedRpc(context.supabase, "governance_reviewers");
    if (error) throw dbError(error.message);
    return (data ?? []) as { user_id: string; email: string; role: string }[];
  });

/** Admin view of how Git sync applies changes. */
export const getGitSyncStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("git_sync")])
  .handler(async ({ context }) => {
    const { isActiveAdminCaller } = await import("./admin-guard");
    if (!(await isActiveAdminCaller(context, "git_sync"))) throw new Error("Forbidden");
    const { data } = await context.supabase
      .from("governance_policy")
      .select("git_sync_mode, allow_static_sync_secret")
      .maybeSingle();
    return {
      mode: (data?.git_sync_mode ?? "proposal") as "direct" | "proposal",
      allowStaticSecret: data?.allow_static_sync_secret === true,
    };
  });

export const setGitSyncMode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("git_sync")])
  .validator((input: unknown) => {
    const m = (input as { mode?: unknown })?.mode;
    if (m !== "direct" && m !== "proposal") throw new Error("invalid_mode");
    return { mode: m as "direct" | "proposal" };
  })
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "governance:setGitSyncMode");
    await assertActiveAdmin(context, "governance_git_sync");
    const { error } = await typedRpc(context.supabase, "governance_set_git_sync_mode", {
      _mode: data.mode,
    });
    if (error) throw dbError(error.message);
    return { ok: true };
  });
