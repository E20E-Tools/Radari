// Users & permissions P3 (drizzle 0100) on a disposable Postgres; every case rolls back.
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { isDisposableDatabase } from "../../scripts/disposable-db";

const read = (p: string) => {
  const u = new URL(p, import.meta.url);
  return existsSync(u) ? readFileSync(u, "utf8") : "";
};
const sql =
  read("../../drizzle/migrations/0099_perm_foundation.sql") +
  "\n" +
  read("../../drizzle/migrations/0100_perm_user_groups.sql");
const isolated =
  isDisposableDatabase(process.env) && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB;
async function run(body: string) {
  const p = Bun.spawn(
    ["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", `begin; ${sql}; ${body}; rollback;`],
    { stdout: "pipe", stderr: "pipe" },
  );
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { ok: code === 0, out: out + err };
}
const A = "d2000000-0000-4000-8000-000000000001";
const V = "d2000000-0000-4000-8000-000000000003";
const user = (id: string, role: string) =>
  `insert into auth.users(id, email, aud, role, instance_id) values ('${id}', '${id}@t.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'); update public.user_roles set role='${role}' where user_id='${id}'`;
const as = (id: string) =>
  `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated"}', true)`;
const fixture = `${user(A, "admin")}; ${user(V, "viewer")};
  insert into public.radar_config(key, value) values ('categories', '[{"id":"tools","name":"Tools"},{"id":"data","name":"Data"}]') on conflict (key) do update set value = excluded.value`;
const groups = `(select array_agg(id) from public.perm_groups where quadrant_id in ('tools','data'))`;

describe.skipIf(!isolated)("perm user groups", () => {
  test("admin sets and replaces groups; change is audited", async () => {
    const r = await run(`${fixture}; ${as(A)};
      select public.perm_set_user_groups('${V}', ${groups});
      select public.perm_set_user_groups('${V}', (select array_agg(id) from public.perm_groups where quadrant_id='tools'));
      select 'members=' || count(*) from public.perm_group_members where user_id='${V}';
      select 'audits=' || count(*) from public.perm_audit where action='set_user_groups'`);
    expect(r.ok).toBe(true);
    expect(r.out).toContain("members=1");
    expect(r.out).toContain("audits=2");
  });
  test("non-admin is refused", async () => {
    const r = await run(
      `${fixture}; ${as(V)}; select public.perm_set_user_groups('${V}', ${groups})`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("forbidden");
  });
  test("unknown group is refused", async () => {
    const r = await run(
      `${fixture}; ${as(A)}; select public.perm_set_user_groups('${V}', array[gen_random_uuid()])`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("invalid_group");
  });
});
