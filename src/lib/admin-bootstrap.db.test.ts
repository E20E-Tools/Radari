// Database tests for role assignment and admin bootstrap. Every scenario runs in a
// transaction that is rolled back, so no real accounts or roles are changed.
import { describe, expect, test } from "bun:test";

// Needs a privileged database connection that can create accounts; skipped otherwise.
async function canReachAuth(): Promise<boolean> {
  if (!process.env.PGHOST) return false;
  const p = Bun.spawn(
    [
      "psql",
      "-At",
      "-c",
      "select has_schema_privilege('auth','usage') and has_table_privilege('auth.users','insert')",
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  return (await new Response(p.stdout).text()).trim() === "t";
}
const hasDb = await canReachAuth();

async function sql(body: string): Promise<{ ok: boolean; out: string }> {
  const proc = Bun.spawn(
    ["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", `begin; ${body}; rollback;`],
    { stdout: "pipe", stderr: "pipe" },
  );
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { ok: code === 0, out: (out + err).replace(/\r\n/g, "\n") };
}

const newUser = (id: string) =>
  `insert into auth.users(id, email, aud, role, instance_id) values ('${id}', '${id}@test.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000')`;
const rolesOf = (id: string) =>
  `select string_agg(role::text, ',') from public.user_roles where user_id = '${id}'`;
const emptyAdmins = `delete from public.user_roles where role = 'admin'; delete from public.admin_bootstrap`;

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";

describe.skipIf(!hasDb)("admin bootstrap", () => {
  test("first user on an empty admin table becomes viewer, not admin", async () => {
    const r = await sql(`${emptyAdmins}; ${newUser(U1)}; ${rolesOf(U1)}`);
    expect(r.ok).toBe(true);
    expect(r.out).toContain("viewer");
    expect(r.out).not.toContain("admin");
  });

  test("simultaneous registrations all receive viewer only", async () => {
    const ids = Array.from({ length: 5 }, (_, i) => `3333333${i}-3333-4333-8333-333333333333`);
    const results = await Promise.all(
      ids.map((id) => sql(`${emptyAdmins}; ${newUser(id)}; ${rolesOf(id)}`)),
    );
    for (const r of results) {
      expect(r.ok).toBe(true);
      expect(r.out.trim().split(/\r?\n/).at(-2)).toBe("viewer");
    }
  });

  test("signed-in users cannot run the bootstrap", async () => {
    const r = await sql(
      `${emptyAdmins}; ${newUser(U1)}; set local role authenticated; select public.bootstrap_admin('${U1}')`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("permission denied");
  });

  test("server bootstrap works once and is logged; a second attempt fails", async () => {
    const ok = await sql(
      `${emptyAdmins}; ${newUser(U1)}; select public.bootstrap_admin('${U1}'); ${rolesOf(U1)}; select count(*) from public.admin_activity where action = 'admin_bootstrap' and target = '${U1}'`,
    );
    expect(ok.ok).toBe(true);
    expect(ok.out).toContain("admin");
    const again = await sql(
      `${emptyAdmins}; ${newUser(U1)}; ${newUser(U2)}; select public.bootstrap_admin('${U1}'); select public.bootstrap_admin('${U2}')`,
    );
    expect(again.ok).toBe(false);
    expect(again.out).toContain("already exists");
  });

  test("recovery only works when no administrator remains", async () => {
    const blocked = await sql(`${newUser(U1)}; select public.bootstrap_admin('${U1}', 'recovery')`);
    expect(blocked.ok).toBe(false);
    const recovered = await sql(
      `delete from public.user_roles where role = 'admin'; insert into public.admin_bootstrap(id, user_id) values (1, '00000000-0000-4000-8000-0000000000ff') on conflict do nothing; ${newUser(U1)}; select public.bootstrap_admin('${U1}', 'recovery'); ${rolesOf(U1)}`,
    );
    expect(recovered.ok).toBe(true);
    expect(recovered.out).toContain("admin");
  });

  test("role changes are written to the activity log", async () => {
    const r = await sql(
      `${newUser(U1)}; select count(*) from public.admin_activity where action = 'role_insert' and target = '${U1}'`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("\n1\n");
  });
});
