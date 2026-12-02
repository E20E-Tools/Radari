// Users & permissions P4 (supabase/pending/perm_groups_matrix.sql) on a disposable Postgres; every case rolls back.
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { isDisposableDatabase } from "../../scripts/disposable-db";

const read = (p: string) => {
  const u = new URL(p, import.meta.url);
  return existsSync(u) ? readFileSync(u, "utf8") : "";
};
const p4 =
  read("../../supabase/pending/perm_groups_matrix.sql") ||
  read("../../drizzle/migrations/0101_perm_groups_matrix.sql");
const base =
  read("../../drizzle/migrations/0099_perm_foundation.sql") +
  "\n" +
  read("../../drizzle/migrations/0100_perm_user_groups.sql");
const isolated =
  isDisposableDatabase(process.env) && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB;
async function run(pre: string, body: string) {
  const p = Bun.spawn(
    [
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-At",
      "-c",
      `begin; ${base}; ${pre}; ${p4}; ${body}; rollback;`,
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { ok: code === 0, out: out + err };
}
const A = "d4000000-0000-4000-8000-000000000001";
const E = "d4000000-0000-4000-8000-000000000002";
const V = "d4000000-0000-4000-8000-000000000003";
const user = (id: string, role: string) =>
  `insert into auth.users(id, email, aud, role, instance_id) values ('${id}', '${id}@t.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'); update public.user_roles set role='${role}' where user_id='${id}'`;
const as = (id: string) =>
  `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated"}', true)`;
const fixture = `${user(A, "admin")}; ${user(E, "editor")}; ${user(V, "viewer")};
  insert into public.radar_config(key, value) values ('categories', '[{"id":"tools","name":"Tools"},{"id":"data","name":"Data"}]') on conflict (key) do update set value = excluded.value;
  insert into public.editor_quadrants(user_id, quadrant) values ('${E}', 'tools')`;
const g = (q: string) => `(select id from public.perm_groups where quadrant_id='${q}')`;

describe.skipIf(!isolated)("perm groups + matrix", () => {
  test("editor quadrant limits move into groups with identical access", async () => {
    const r = await run(
      fixture,
      `${as(E)};
      select 'tools=' || public.perm_can_quadrant('${E}', 'tools', true) , 'data=' || public.perm_can_quadrant('${E}', 'data', true);
      select 'member=' || count(*) from public.perm_group_members where user_id='${E}'`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("tools=true");
    expect(r.out).toContain("data=false");
    expect(r.out).toContain("member=1");
  });
  test("admin creates, renames, fills and deletes a custom group; all audited", async () => {
    const r = await run(
      fixture,
      `${as(A)};
      select public.perm_group_save(null, 'Architects', 'EA team');
      select public.perm_group_save((select id from public.perm_groups where name='Architects'), 'Lead architects', null);
      select public.perm_group_set_members((select id from public.perm_groups where name='Lead architects'), array['${V}'::uuid]);
      select public.perm_group_delete((select id from public.perm_groups where name='Lead architects'));
      select 'left=' || count(*) from public.perm_groups where name like '%rchitects';
      select 'audits=' || count(*) from public.perm_audit where action in ('group_create','group_update','set_group_members','group_delete')`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("left=0");
    expect(r.out).toContain("audits=4");
  });
  test("quadrant groups cannot be deleted", async () => {
    const r = await run(fixture, `${as(A)}; select public.perm_group_delete(${g("tools")})`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("quadrant_group_protected");
  });
  test("duplicate group name is refused", async () => {
    const r = await run(fixture, `${as(A)}; select public.perm_group_save(null, 'tools', null)`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("duplicate_name");
  });
  test("service grant to a group changes a viewer's level; inherit removes it", async () => {
    const r = await run(
      fixture,
      `${as(A)};
      select public.perm_group_set_members(${g("data")}, array['${V}'::uuid]);
      select public.perm_set_service_grant('group', ${g("data")}, 'reports.export', 'read');
      select 'lvl1=' || public.perm_service_level('${V}', 'reports.export');
      select public.perm_set_service_grant('group', ${g("data")}, 'reports.export', 'inherit');
      select 'lvl2=' || public.perm_service_level('${V}', 'reports.export')`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("lvl1=read");
    expect(r.out).toContain("lvl2=none");
  });
  test("direct quadrant grant 'none' blocks an editor; expired grants are ignored", async () => {
    const r = await run(
      fixture,
      `${as(A)};
      select public.perm_set_quadrant_grant('user', '${E}', 'tools', 'none');
      select 'e1=' || public.perm_can_quadrant('${E}', 'tools', true);
      reset role; update public.perm_user_quadrants set expires_at = now() - interval '1 day' where user_id='${E}'; ${as(E)};
      select 'e2=' || public.perm_can_quadrant('${E}', 'tools', true)`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("e1=false");
    expect(r.out).toContain("e2=true");
  });
  test("invalid inputs are refused", async () => {
    for (const body of [
      `select public.perm_set_quadrant_grant('user', '${E}', 'nope', 'edit')`,
      `select public.perm_set_service_grant('user', '${E}', 'nope', 'read')`,
      `select public.perm_set_service_grant('user', '${E}', 'ai.use', 'super')`,
      `select public.perm_set_service_grant('user', '${E}', 'ai.use', 'read', now() - interval '1 hour')`,
    ]) {
      const r = await run(fixture, `${as(A)}; ${body}`);
      expect(r.ok).toBe(false);
    }
  });
  test("non-admins cannot call any write function", async () => {
    for (const body of [
      `select public.perm_group_save(null, 'X', null)`,
      `select public.perm_group_set_members(${g("tools")}, array['${E}'::uuid])`,
      `select public.perm_set_quadrant_grant('user', '${E}', 'data', 'edit')`,
      `select public.perm_set_service_grant('user', '${E}', 'ai.manage', 'admin')`,
    ]) {
      const r = await run(fixture, `${as(E)}; ${body}`);
      expect(r.ok).toBe(false);
      expect(r.out).toMatch(/forbidden|permission denied/);
    }
  });
  test("perm_my_services returns only the caller's levels", async () => {
    const r = await run(
      fixture,
      `${as(V)}; select 'n=' || count(*) || ' none=' || count(*) filter (where level='none') from public.perm_my_services()`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toMatch(/n=27 none=\d+/);
  });
});
