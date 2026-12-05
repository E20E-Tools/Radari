import { requireAuthRate } from "./auth-rate.server";
import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertActiveAdmin } from "@/lib/admin-guard";
import { credentialPath } from "@/lib/credential-guard";
import { authorizeIdentityMutation } from "./identity-mutation";
import {
  roleSchema,
  toRoleError,
  userQuerySchema,
  type AppRole,
  type RoleError,
} from "@/lib/roles";
import { applyRole, fetchUserPage } from "@/lib/staff.functions";
import { mapMemberStats, type MemberStatsRow } from "@/lib/member-stats";
import { readAll } from "./read-all";

export interface Member {
  userId: string;
  email: string;
  createdAt: string;
  lastSignIn: string | null;
  role: AppRole;
  suspended: boolean;
  signIns: number;
  edits: number;
  questions: number;
  lastActivity: string | null;
}
export interface MemberPage {
  members: Member[];
  total: number;
}
type Result = { ok: boolean; error?: RoleError; pending?: boolean };

async function requireAdmin(context: { supabase: SupabaseClient; userId: string }) {
  await assertActiveAdmin(context);
}

/** Admin-only: one searchable page of accounts with activity counts for that page only. */
export const listMembers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => userQuerySchema.parse(d ?? {}))
  .handler(async ({ data, context }): Promise<MemberPage> => {
    const page = await fetchUserPage(context, data);
    const ids = page.users.map((u) => u.userId);
    if (!ids.length) return { members: [], total: page.total };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Preferred path: one admin-only SQL aggregation (R18). Until that migration
    // is installed the function is missing (PGRST202) and we fall back to the
    // legacy in-page aggregation below.
    // loose-rpc: R18 member_activity_stats is staged and absent from the generated types.
    const { data: stats, error: statsError } = await supabaseAdmin.rpc(
      "member_activity_stats" as never,
      { _user_ids: ids } as never,
    );
    if (!statsError && stats)
      return {
        total: page.total,
        members: mapMemberStats(page.users, stats as unknown as MemberStatsRow[]) as Member[],
      };
    const [{ data: acts }, { data: logs }] = await Promise.all([
      readAll(
        (from, to) =>
          supabaseAdmin
            .from("admin_activity")
            .select("user_id, action, created_at")
            .in("user_id", ids)
            .order("id")
            .range(from, to),
        10_000,
      ),
      readAll(
        (from, to) =>
          supabaseAdmin
            .from("assistant_logs")
            .select("user_id, created_at")
            .in("user_id", ids)
            .order("id")
            .range(from, to),
        10_000,
      ),
    ]);
    return {
      total: page.total,
      members: page.users.map((u) => {
        const mine = (acts ?? []).filter((a) => a.user_id === u.userId);
        const qs = (logs ?? []).filter((l) => l.user_id === u.userId);
        const times = [...mine.map((a) => a.created_at), ...qs.map((q) => q.created_at)]
          .sort()
          .reverse();
        return {
          userId: u.userId,
          email: u.email,
          createdAt: u.createdAt,
          lastSignIn: u.lastSignIn,
          role: u.role,
          suspended: Boolean(u.suspended),
          signIns: mine.filter((a) => a.action === "sign_in").length,
          edits: mine.filter((a) => a.action !== "sign_in" && !a.action.startsWith("role_")).length,
          questions: qs.length,
          lastActivity: times[0] ?? null,
        };
      }),
    };
  });

/** Admin edits an account's email and role; the email change is reverted if the role change fails. */
export const updateMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        userId: z.string().uuid(),
        email: z.string().trim().email().max(255),
        role: roleSchema,
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<Result> => {
    await requireAuthRate(context.userId, "members:updateMember");
    await requireAdmin(context);
    if (data.userId === context.userId && data.role !== "admin")
      return { ok: false, error: "self" };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: before } = await supabaseAdmin.auth.admin.getUserById(data.userId);
    if (!before?.user) return { ok: false, error: "not_found" };
    const oldEmail = before.user.email ?? "";
    const emailChanged = oldEmail.toLowerCase() !== data.email.toLowerCase();
    const cred = await import("@/lib/credentials.server");
    const pending =
      emailChanged &&
      credentialPath({
        callerId: context.userId,
        targetId: data.userId,
        targetIsAdmin: await cred.isAdminTarget(data.userId),
      }) === "pending";
    if (emailChanged && !pending) {
      try {
        await authorizeIdentityMutation(supabaseAdmin, data.userId, "email");
      } catch {
        return { ok: false, error: "failed" };
      }
    }
    // Role change first (database guards apply); then the email change, direct or pending.
    const res = await applyRole(context, data.userId, data.role);
    // Do not combine a queued demotion with a credential mutation. The administrator
    // can request the email separately while the original role remains unchanged.
    if (res.pending) return res;
    if (!res.ok || !emailChanged) return res;
    if (pending) {
      const r = await cred.createCredentialRequest(
        context.userId,
        data.userId,
        "email",
        data.email,
      );
      return r.ok ? { ok: true, pending: true } : { ok: false, error: toRoleError(r.error) };
    }
    const r = await cred.applyEmailChange(context.userId, data.userId, data.email);
    return r.ok ? { ok: true } : { ok: false, error: toRoleError(r.error) };
  });

/** Admin deletes an account. The final active admin is protected in the database. */
export const deleteMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ userId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<Result> => {
    await requireAuthRate(context.userId, "members:deleteMember");
    await requireAdmin(context);
    if (data.userId === context.userId) return { ok: false, error: "self" };
    const cred = await import("./credentials.server");
    if (await cred.isAdminTarget(data.userId)) {
      const db: SupabaseClient = context.supabase;
      // Loose compatibility: R03 approval function is staged and absent from generated schema.
      const r = await db.rpc("admin_account_action_request", {
        _target: data.userId,
        _action: "delete",
        _role: null,
      });
      return r.error ? { ok: false, error: "failed" } : { ok: true, pending: true };
    }
    // Deletion remains stopped; never use Auth deletion as a fallback or compensation.
    return { ok: false, error: "deletion_disabled" };
  });
