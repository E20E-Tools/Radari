import { describe, expect, mock, test } from "bun:test";

mock.module("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
mock.module("@tanstack/react-start", () => {
  interface MockChain {
    middleware: () => MockChain;
    inputValidator: () => MockChain;
    handler: (h: unknown) => unknown;
  }
  const chain: MockChain = {
    middleware: () => chain,
    inputValidator: () => chain,
    handler: (h: unknown) => h,
  };
  return { createServerFn: () => chain };
});

const { pageCount, toRange, toRoleError, userQuerySchema } = await import("./roles");
const { applyRole, fetchUserPage } = await import("./staff.functions");

function fakeCtx(
  rpc: (
    name: string,
    args: Record<string, unknown>,
  ) => {
    data?: unknown;
    error?: { message: string } | null;
  },
  userId = "me",
) {
  const calls: Array<[string, Record<string, unknown>]> = [];
  return {
    calls,
    ctx: {
      userId,
      supabase: {
        rpc: async (n: string, a: Record<string, unknown>) => (calls.push([n, a]), rpc(n, a)),
      },
    },
  };
}

describe("pagination", () => {
  test("page 3 of size 20 skips 40 rows", () => {
    expect(toRange(userQuerySchema.parse({ page: 3, pageSize: 20 }))).toEqual({
      limit: 20,
      offset: 40,
    });
  });
  test("page size above 100 is rejected", () => {
    expect(() => userQuerySchema.parse({ pageSize: 101 })).toThrow();
  });
  test("page count is at least 1 and rounds up", () => {
    expect(pageCount(0, 25)).toBe(1);
    expect(pageCount(51, 25)).toBe(3);
  });
  test("list passes search, role and range to the database", async () => {
    const { ctx, calls } = fakeCtx(() => ({
      data: [
        {
          user_id: "u1",
          email: "a@x.io",
          role: "editor",
          created_at: "t",
          last_sign_in_at: null,
          suspended: false,
          total_count: 42,
        },
      ],
    }));
    const res = await fetchUserPage(ctx, { search: "a@", role: "editor", page: 2, pageSize: 10 });
    expect(calls[0]).toEqual([
      "admin_list_users",
      { _search: "a@", _role: "editor", _limit: 10, _offset: 10 },
    ]);
    expect(res.total).toBe(42);
    expect(res.users[0].role).toBe("editor");
  });
  test("visitor is no longer a valid role filter", () => {
    expect(() => userQuerySchema.parse({ role: "visitor" })).toThrow();
  });
});

describe("authorization and failures", () => {
  test("non-admin listing is refused", async () => {
    const { ctx } = fakeCtx(() => ({ error: { message: "forbidden" } }));
    await expect(fetchUserPage(ctx, {})).rejects.toThrow("forbidden");
  });
  test("non-admin role change returns forbidden", async () => {
    const { ctx } = fakeCtx(() => ({ error: { message: "forbidden" } }));
    expect(await applyRole(ctx, "other", "admin")).toEqual({ ok: false, error: "forbidden" });
  });
  test("admin cannot demote themselves (no database call made)", async () => {
    const { ctx, calls } = fakeCtx(() => ({ error: null }));
    expect(await applyRole(ctx, "me", "viewer")).toEqual({ ok: false, error: "self" });
    expect(calls.length).toBe(0);
  });
  test("demoting the last admin surfaces last_admin", async () => {
    const { ctx } = fakeCtx(() => ({ error: { message: "ERROR: last_admin" } }));
    expect(await applyRole(ctx, "other", "editor")).toEqual({ ok: false, error: "last_admin" });
  });
  test("raw provider errors are not leaked", () => {
    expect(toRoleError("duplicate key value violates constraint user_roles_pkey")).toBe("failed");
    expect(toRoleError("User already registered")).toBe("exists");
  });
  test("concurrent role changes each go through one atomic database call", async () => {
    let admins = 2;
    const { ctx, calls } = fakeCtx((_n, a) => {
      if (a._role !== "admin") {
        if (admins <= 1) return { error: { message: "last_admin" } };
        admins -= 1;
      }
      return { error: null };
    });
    const results = await Promise.all([
      applyRole(ctx, "a1", "viewer"),
      applyRole(ctx, "a2", "viewer"),
    ]);
    expect(calls.length).toBe(2);
    expect(results.filter((r) => r.ok).length).toBe(1);
    expect(results.find((r) => !r.ok)?.error).toBe("last_admin");
  });
});
