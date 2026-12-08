import { expect, setDefaultTimeout, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isDisposableDatabase } from "../../scripts/disposable-db";
import { executeIdentity, type IdentityClaim } from "./identity-execution";
import { authorizeIdentityMutation, runIdentityMutation } from "./identity-mutation";
// Each test starts real PostgreSQL sessions (about 2-5 s, more on a loaded machine), which the
// 5 s default often exceeded; a timeout also leaves sessions open that starve later files.
setDefaultTimeout(30_000);

if (!isDisposableDatabase(process.env)) throw Error("Account flow requires isolated PostgreSQL");
let sequence = 0;
const ids = [1, 2, 3, 4, 5].map((n) => `c3000000-0000-4000-8000-${String(n).padStart(12, "0")}`);
const [actor, target, approver, operator, reviewer] = ids;
const request = "c3000000-0000-4000-8000-000000000100";
function literal(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "boolean") return String(value);
  return `'${String(value).replaceAll("'", "''")}'`;
}
function sql(db: string, text: string) {
  const r = Bun.spawnSync(["psql", "-X", "-v", "ON_ERROR_STOP=1", "-At", "-c", text], {
    env: { ...process.env, PGDATABASE: db },
    stdout: "pipe",
    stderr: "pipe",
  });
  if (r.exitCode !== 0) throw Error(r.stderr.toString());
  return r.stdout.toString().trim();
}
function fixture(action: "email" | "password" | "suspend") {
  const db = `r03_flow_${++sequence}`;
  sql("template1", `CREATE DATABASE ${db} TEMPLATE postgres;`);
  sql(
    db,
    `INSERT INTO auth.users(id,email) VALUES ${ids.map((id, i) => `('${id}','flow${i}@r03.invalid')`).join(",")}; UPDATE public.user_roles SET role='admin' WHERE user_id IN (${ids.map(literal).join(",")});`,
  );
  if (action === "suspend") {
    sql(
      db,
      `INSERT INTO public.admin_account_action_requests(id,target_user,requested_by,action,status,decided_by,decided_at) VALUES('${request}','${target}','${actor}','suspend','approved','${approver}',now());`,
    );
  } else {
    sql(
      db,
      `INSERT INTO public.admin_credential_requests(id,target_user,requested_by,action,new_email) VALUES('${request}','${target}','${actor}','${action}',${action === "email" ? "'terminal@r03.invalid'" : "NULL"});`,
    );
  }
  sql(db, "UPDATE public.admin_identity_rollout SET execution_enabled=true WHERE id;");
  return db;
}
function client(db: string): SupabaseClient {
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => ({
      data: JSON.parse(
        sql(db, "SELECT to_jsonb(r) FROM public.admin_identity_rollout r WHERE id;"),
      ),
      error: null,
    }),
  };
  return {
    from: () => query,
    rpc: async (name: string, args: Record<string, unknown>) => {
      try {
        const params = Object.entries(args)
          .map(([key, value]) => `${key} => ${literal(value)}`)
          .join(",");
        const result =
          sql(db, `SET ROLE service_role; SELECT to_jsonb(public.${name}(${params}));`)
            .split(/\r?\n/)
            .at(-1) ?? "";
        return { data: result ? JSON.parse(result) : null, error: null };
      } catch {
        return { data: null, error: { message: "isolated_rpc_denied" } };
      }
    },
  } as unknown as SupabaseClient;
}
async function flow(
  db: string,
  action: "email" | "password" | "suspend",
  uncertain: "none" | "sessions" | "completion" = "none",
) {
  const dbClient = client(db);
  let authCalls = 0;
  const kind = action === "suspend" ? "account" : "credential";
  const result = await executeIdentity({
    claim: async () =>
      JSON.parse(
        sql(
          db,
          `SET ROLE service_role; SELECT public.admin_identity_claim('${request}','${approver}','${kind}');`,
        )
          .split(/\r?\n/)
          .at(-1) ?? "",
      ) as IdentityClaim,
    apply: async (claim) => {
      if (!claim.token || !claim.target) return false;
      const r = await runIdentityMutation({
        authorize: () =>
          authorizeIdentityMutation(
            dbClient,
            claim.target ?? null,
            action,
            { requestId: request, actor: approver ?? "", token: claim.token ?? "" },
            action === "email" ? "terminal@r03.invalid" : undefined,
          ),
        // Controlled Auth stand-in mutates only auth.users in this disposable DB.
        // No hosted HTTP endpoint, credentials or mail provider is involved.
        apply: async () => {
          authCalls++;
          if (action === "email")
            sql(db, `UPDATE auth.users SET email='terminal@r03.invalid' WHERE id='${target}';`);
          if (action === "suspend")
            sql(
              db,
              `UPDATE auth.users SET banned_until=now()+interval '1 year' WHERE id='${target}';`,
            );
          return true;
        },
        revoke: async () =>
          uncertain === "sessions"
            ? null
            : Number(sql(db, `SELECT public.revoke_user_sessions('${target}');`)),
        record: async () => {
          sql(
            db,
            `SELECT public.audit_record('${approver}','user.isolated_flow','${target}','success','local Auth stand-in');`,
          );
        },
      });
      return r.ok;
    },
    finish: async (token, success) => {
      if (uncertain === "completion") throw Error("simulated lost completion");
      sql(
        db,
        `SET ROLE service_role; SELECT public.admin_identity_finish('${request}',${literal(token)},${success},${success ? "NULL" : "'uncertain'"});`,
      );
    },
  });
  return { result, authCalls };
}
for (const action of ["email", "suspend", "password"] as const) {
  test(`R03 actual executor and gate read back isolated ${action} completion`, async () => {
    const db = fixture(action);
    const result = await flow(db, action);
    expect(result.result.ok).toBe(true);
    expect(result.authCalls).toBe(1);
    expect(
      sql(db, "SELECT state,dispatched_at IS NOT NULL FROM public.admin_identity_executions;"),
    ).toBe("completed|t");
    const again = await flow(db, action);
    expect(again.result.ok).toBe(true);
    expect(again.authCalls).toBe(0);
    expect(sql(db, `SELECT count(*) FROM auth.users WHERE id='${target}';`)).toBe("1");
  });
}
for (const failure of ["sessions", "completion"] as const) {
  test(`R03 partial ${failure} result reconciles from real isolated account read-back without replay`, async () => {
    const db = fixture("email");
    const result = await flow(db, "email", failure);
    expect(result.result.ok).toBe(false);
    expect(result.authCalls).toBe(1);
    expect(sql(db, `SELECT email FROM auth.users WHERE id='${target}';`)).toBe(
      "terminal@r03.invalid",
    );
    sql(
      db,
      `SELECT public.admin_identity_reconcile(request_id,token,'${operator}','${reviewer}','incident:isolated:terminal','completed',true) FROM public.admin_identity_executions;`,
    );
    expect(sql(db, "SELECT state FROM public.admin_identity_executions;")).toBe("completed");
    const again = await flow(db, "email");
    expect(again.authCalls).toBe(0);
    expect(again.result.ok).toBe(true);
  });
}
test("R03 uncertain reset-mail outcome remains held, never resent", async () => {
  const db = fixture("password");
  const result = await flow(db, "password", "completion");
  expect(result.result.ok).toBe(false);
  expect(() =>
    sql(
      db,
      `SELECT public.admin_identity_reconcile(request_id,token,'${operator}','${reviewer}','incident:mail:unknown','completed',true) FROM public.admin_identity_executions;`,
    ),
  ).toThrow("unverifiable_outcome");
  sql(
    db,
    `SELECT public.admin_identity_reconcile(request_id,token,'${operator}','${reviewer}','incident:mail:unknown','hold',true) FROM public.admin_identity_executions;`,
  );
  const again = await flow(db, "password");
  expect(again.result.ok).toBe(false);
  expect(again.authCalls).toBe(0);
});
for (const action of ["create", "email", "password", "suspend", "reactivate", "delete"]) {
  test(`R03 real isolated rollout blocks unreserved ${action} with no Auth transport calls`, async () => {
    const db = fixture("email");
    let calls = 0;
    const result = await runIdentityMutation({
      authorize: () => authorizeIdentityMutation(client(db), target ?? null, action),
      apply: async () => {
        calls++;
        return true;
      },
      revoke: async () => 0,
      record: async () => {},
    });
    expect(result.ok).toBe(false);
    expect(calls).toBe(0);
    expect(sql(db, `SELECT email FROM auth.users WHERE id='${target}';`)).toBe("flow1@r03.invalid");
  });
}
