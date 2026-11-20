import { expect, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { authorizeIdentityMutation, runIdentityMutation } from "./identity-mutation";

function client(data: unknown, error: unknown = null): SupabaseClient {
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => ({ data, error }),
  };
  return { from: () => query, rpc: async () => ({ data, error }) } as unknown as SupabaseClient;
}
for (const action of ["create", "email", "password", "suspend", "reactivate", "delete"]) {
  test(`R03 enabled rollout blocks direct ${action} with zero Auth calls`, async () => {
    let calls = 0;
    const result = await runIdentityMutation({
      authorize: () =>
        authorizeIdentityMutation(client({ execution_enabled: true }), "target", action),
      apply: async () => {
        calls++;
        return true;
      },
      revoke: async () => {
        calls++;
        return 0;
      },
      record: async () => {
        calls++;
      },
    });
    expect(result.ok).toBe(false);
    expect(calls).toBe(0);
  });
}
test("R03 explicit disabled and known pre-migration absence retain legacy compatibility", async () => {
  await authorizeIdentityMutation(client({ execution_enabled: false }), "target", "email");
  await authorizeIdentityMutation(client(null, { code: "42P01" }), "target", "email");
});
for (const [data, error] of [
  [null, null],
  [null, { code: "42501" }],
  [{ execution_enabled: "false" }, null],
]) {
  test(`R03 unavailable rollout refuses direct mutation ${JSON.stringify([data, error])}`, async () => {
    expect(authorizeIdentityMutation(client(data, error), "target", "email")).rejects.toThrow();
  });
}
test("R03 token authorization must positively return true", async () => {
  const permit = { requestId: "id", token: "token", actor: "actor" };
  expect(authorizeIdentityMutation(client(null), "target", "email", permit)).rejects.toThrow();
  await authorizeIdentityMutation(client(true), "target", "email", permit);
});
for (const failure of ["apply", "sessions", "audit", "throw"] as const) {
  test(`R03 ${failure} uncertainty never reports success or repeats Auth`, async () => {
    let calls = 0;
    const result = await runIdentityMutation({
      authorize: async () => {},
      apply: async () => {
        calls++;
        if (failure === "throw") throw Error("private");
        return failure !== "apply";
      },
      revoke: async () => (failure === "sessions" ? null : 0),
      record: async () => {
        if (failure === "audit") throw Error("private");
      },
    });
    expect(result).toEqual({ ok: false, error: "operator_review_required" });
    expect(calls).toBe(1);
  });
}
test("R03 success waits for sessions and durable audit", async () => {
  const order: string[] = [];
  const result = await runIdentityMutation({
    authorize: async () => {
      order.push("authorize");
    },
    apply: async () => {
      order.push("auth");
      return true;
    },
    revoke: async () => {
      order.push("sessions");
      return 0;
    },
    record: async () => {
      order.push("audit");
    },
  });
  expect(result.ok).toBe(true);
  expect(order).toEqual(["authorize", "auth", "sessions", "audit"]);
});
