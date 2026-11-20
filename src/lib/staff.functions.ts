import { requireAuthRate } from "./auth-rate.server";
import { passwordProblem } from "./password-policy";
import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertActiveAdmin } from "@/lib/admin-guard";
import { credentialPath, maskEmail } from "@/lib/credential-guard";
import { authorizeIdentityMutation, runIdentityMutation } from "./identity-mutation";
import {
  roleSchema,
  toRange,
  toRoleError,
  userQuerySchema,
  type AppRole,
  type RoleError,
} from "@/lib/roles";

export type StaffRole = AppRole;
export interface StaffMember {
  userId: string;
  email: string;
  role: StaffRole;
  suspended?: boolean;
  createdAt: string;
  lastSignIn: string | null;
}
export interface StaffPage {
  users: StaffMember[];
  total: number;
}
type Result = { ok: boolean; error?: RoleError; pending?: boolean; userId?: string };
type Ctx = { supabase: SupabaseClient; userId: string };

async function assertAdmin(context: Ctx) {
  await assertActiveAdmin(context);
}

/** Admin-only, server-side paginated and searchable user list (via the admin_list_users DB function). */
export async function fetchUserPage(
  context: Ctx,
  input: z.input<typeof userQuerySchema>,
): Promise<StaffPage> {
  const q = userQuerySchema.parse(input);
  const { limit, offset } = toRange(q);
  const { data, error } = await context.supabase.rpc("admin_list_users", {
    _search: q.search,
    _role: q.role,
    _limit: limit,
    _offset: offset,
  });
  if (error) throw new Error(toRoleError(error.message));
  const rows = (data ?? []) as Array<{
    user_id: string;
    email: string;
    role: string;
    created_at: string;
    last_sign_in_at: string | null;
    suspended: boolean;
    total_count: number;
  }>;
  return {
    total: Number(rows[0]?.total_count ?? 0),
    users: rows.map((r) => ({
      userId: r.user_id,
      email: r.email ?? r.user_id,
      role: (roleSchema.safeParse(r.role).success ? r.role : "viewer") as StaffRole,
      suspended: r.suspended,
      createdAt: r.created_at,
      lastSignIn: r.last_sign_in_at,
    })),
  };
}

async function findByEmail(context: Ctx, email: string) {
  const page = await fetchUserPage(context, { search: email, pageSize: 100 });
  return page.users.find((u) => u.email.toLowerCase() === email.toLowerCase()) ?? null;
}

/** Atomic role change in the database (admin check, last-admin guard and audit run there). */
export async function applyRole(context: Ctx, target: string, role: StaffRole): Promise<Result> {
  if (target === context.userId && role !== "admin") return { ok: false, error: "self" };
  const { error } = await context.supabase.rpc("set_user_role", { _target: target, _role: role });
  if (error?.message.includes("approval_required")) {
    const db: SupabaseClient = context.supabase;
    const requested = await db.rpc("admin_account_action_request", {
      _target: target,
      _action: "demote",
      _role: role,
    });
    return requested.error ? { ok: false, error: "failed" } : { ok: true, pending: true };
  }
  return error ? { ok: false, error: toRoleError(error.message) } : { ok: true };
}

export const listStaff = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => userQuerySchema.parse(d ?? {}))
  .handler(async ({ data, context }): Promise<StaffPage> => fetchUserPage(context, data));

export const setStaffRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ email: z.string().trim().email().max(255), role: roleSchema }).parse(d),
  )
  .handler(async ({ data, context }): Promise<Result> => {
    await requireAuthRate(context.userId, "staff:setStaffRole");
    await assertAdmin(context);
    const target = await findByEmail(context, data.email);
    if (!target) return { ok: false, error: "not_found" };
    return applyRole(context, target.userId, data.role);
  });

/** No destructive compensation: partial creation requires operator review. */
export const createStaffUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        email: z.string().trim().email().max(255),
        password: z.string().refine((v) => passwordProblem(v) === null, "weak_password"),
        role: roleSchema,
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<Result> => {
    await requireAuthRate(context.userId, "staff:createStaffUser");
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    try {
      await authorizeIdentityMutation(supabaseAdmin, null, "create");
    } catch {
      return { ok: false, error: "failed" };
    }
    const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
    });
    if (error || !created.user) return { ok: false, error: toRoleError(error?.message) };
    const res = await applyRole(context, created.user.id, data.role);
    if (!res.ok) {
      const { auditCredential } = await import("@/lib/credentials.server");
      await auditCredential(
        context.userId,
        "user.create_incomplete",
        created.user.id,
        "role_assignment_failed; operator_review_required",
        "failed",
      );
      return { ok: false, error: "operator_review_required" };
    }
    const { auditCredential } = await import("@/lib/credentials.server");
    await auditCredential(
      context.userId,
      "user.create",
      created.user.id,
      `${maskEmail(data.email)} role=${data.role}`,
    );
    return { ok: true, userId: created.user.id };
  });

/** Admin changes a user's email, sets a new password, or suspends/reactivates the account. */
export const updateStaffAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .discriminatedUnion("action", [
        z.object({
          userId: z.string().uuid(),
          action: z.literal("email"),
          value: z.string().trim().email().max(255),
        }),
        z.object({
          userId: z.string().uuid(),
          action: z.literal("password"),
          value: z.string().refine((v) => passwordProblem(v) === null, "weak_password"),
        }),
        z.object({ userId: z.string().uuid(), action: z.literal("suspend") }),
        z.object({ userId: z.string().uuid(), action: z.literal("reactivate") }),
        z.object({ userId: z.string().uuid(), action: z.literal("delete") }),
      ])
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<Result> => {
    await requireAuthRate(context.userId, "staff:updateStaffAccount");
    await assertAdmin(context);
    if (data.userId === context.userId && (data.action === "suspend" || data.action === "delete"))
      return { ok: false, error: "self" };
    if (data.action === "delete") {
      const cred = await import("./credentials.server");
      // Admin accounts must be changed to another role first (last-admin and four-eyes rules stay intact).
      if (await cred.isAdminTarget(data.userId)) return { ok: false, error: "admin_target" };
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      return runIdentityMutation({
        authorize: () => authorizeIdentityMutation(supabaseAdmin, data.userId, "delete"),
        revoke: () => cred.revokeSessions(data.userId),
        apply: async () => !(await supabaseAdmin.auth.admin.deleteUser(data.userId)).error,
        record: () =>
          cred.auditCredential(context.userId, "user.delete", data.userId, "deleted_by_admin"),
      }).then((r) => (r.ok ? { ok: true } : { ok: false, error: "operator_review_required" }));
    }
    if (data.action === "suspend") {
      const cred = await import("./credentials.server");
      if (await cred.isAdminTarget(data.userId)) {
        const db: SupabaseClient = context.supabase;
        const r = await db.rpc("admin_account_action_request", {
          _target: data.userId,
          _action: "suspend",
          _role: null,
        });
        return r.error ? { ok: false, error: "failed" } : { ok: true, pending: true };
      }
      const { error } = await context.supabase.rpc("assert_admin_removable", {
        _target: data.userId,
      });
      if (error) return { ok: false, error: toRoleError(error.message) };
    }
    if (data.action === "email" || data.action === "password") {
      const cred = await import("@/lib/credentials.server");
      const path = credentialPath({
        callerId: context.userId,
        targetId: data.userId,
        targetIsAdmin: await cred.isAdminTarget(data.userId),
        action: data.action,
      });
      if (path === "pending") {
        const r = await cred.createCredentialRequest(
          context.userId,
          data.userId,
          data.action,
          data.action === "email" ? data.value : null,
        );
        return r.ok ? { ok: true, pending: true } : { ok: false, error: toRoleError(r.error) };
      }
      const r =
        data.action === "email"
          ? await cred.applyEmailChange(context.userId, data.userId, data.value)
          : await cred.applyPasswordSet(context.userId, data.userId, data.value);
      return r.ok ? { ok: true } : { ok: false, error: toRoleError(r.error) };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const cred = await import("./credentials.server");
    const result = await runIdentityMutation({
      authorize: () => authorizeIdentityMutation(supabaseAdmin, data.userId, data.action),
      apply: async () =>
        !(
          await supabaseAdmin.auth.admin.updateUserById(data.userId, {
            ban_duration: data.action === "suspend" ? "876000h" : "none",
          })
        ).error,
      revoke: () => cred.revokeSessions(data.userId),
      record: () =>
        cred.auditCredential(
          context.userId,
          `user.${data.action}`,
          data.userId,
          "sessions_revoked",
        ),
    });
    return result.ok
      ? { ok: true }
      : {
          ok: false,
          error:
            result.error === "operator_review_required" ? "operator_review_required" : "failed",
        };
  });
