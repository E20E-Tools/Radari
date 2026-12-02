// Users & permissions: server-side "No access" (drizzle/migrations/0102_perm_server_enforcement.sql) on a disposable Postgres; every case rolls back.
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { isDisposableDatabase } from "../../scripts/disposable-db";

const read = (p: string) => {
  const u = new URL(p, import.meta.url);
  return existsSync(u) ? readFileSync(u, "utf8") : "";
};
const change =
  read("../../drizzle/migrations/0102_perm_server_enforcement.sql") ||
  read("../../drizzle/migrations/0102_perm_server_enforcement.sql");
const base = ["0099_perm_foundation", "0100_perm_user_groups", "0101_perm_groups_matrix"]
  .map((m) => read(`../../drizzle/migrations/${m}.sql`))
  .join("\n");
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
      `begin; ${base}; ${pre}; ${change}; ${body}; rollback;`,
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
const A = "d5000000-0000-4000-8000-000000000001";
const E = "d5000000-0000-4000-8000-000000000002";
const V = "d5000000-0000-4000-8000-000000000003";
const user = (id: string, role: string) =>
  `insert into auth.users(id, email, aud, role, instance_id) values ('${id}', '${id}@t.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'); update public.user_roles set role='${role}' where user_id='${id}'`;
const as = (id: string) =>
  `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated"}', true)`;
const fixture = `${user(A, "admin")}; ${user(E, "editor")}; ${user(V, "viewer")};
  insert into public.radar_config(key, value) values ('categories', '[{"id":"tools","name":"Tools"},{"id":"data","name":"Data"}]') on conflict (key) do update set value = excluded.value;
  insert into public.editor_quadrants(user_id, quadrant) values ('${E}', 'tools');
  insert into public.radar_items(id, data, sort) values ('s-tools', '{"id":"s-tools","name":"T","ring":"adopt","quadrant":"tools"}', 1), ('s-data', '{"id":"s-data","name":"D","ring":"adopt","quadrant":"data"}', 2) on conflict (id) do nothing`;
const claims = (id: string) =>
  `reset role; select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated"}', true)`;
const g = (q: string) => `(select id from public.perm_groups where quadrant_id='${q}')`;

describe.skipIf(!isolated)("perm server enforcement", () => {
  test("no grants: nobody is denied (baseline unchanged)", async () => {
    const r = await run(
      fixture,
      `${as(V)}; select public.perm_require_service('ai.use'); select 'v=' || count(*) from public.perm_my_denied_services();
       ${as(E)}; select public.perm_require_service('technologies.edit'); select 'e=' || count(*) from public.perm_my_locked_technologies()`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("v=0");
    expect(r.out).toContain("e=0");
  });
  test("explicit user deny blocks the service on the server", async () => {
    const r = await run(
      fixture,
      `${as(A)}; select public.perm_set_service_grant('user', '${E}', 'ai.use', 'none');
       ${as(E)}; select 'd=' || string_agg(x, ',') from public.perm_my_denied_services() x; select public.perm_require_service('ai.use')`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("d=ai.use");
    expect(r.out).toContain("permission_denied:ai.use");
  });
  test("group deny applies to members; admins are never denied", async () => {
    const r = await run(
      fixture,
      `${as(A)}; select public.perm_group_set_members(${g("data")}, array['${V}'::uuid, '${A}'::uuid]);
       select public.perm_set_service_grant('group', ${g("data")}, 'reports.export', 'none');
       select public.perm_require_service('reports.export'); select 'admin-ok';
       ${as(V)}; select public.perm_require_service('reports.export')`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("admin-ok");
    expect(r.out).toContain("permission_denied:reports.export");
  });
  test("technologies.edit deny blocks technology writes even for a quadrant editor", async () => {
    const r = await run(
      fixture,
      `${as(A)}; select public.perm_set_service_grant('user', '${E}', 'technologies.edit', 'none');
       ${claims(E)}; delete from public.radar_items where id='s-tools'`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("permission_denied:technologies.edit");
  });
  test("technology lock blocks one item only and shows in the caller's lock list", async () => {
    const r = await run(
      fixture,
      `${as(A)}; select public.perm_set_technology_grant('user', '${E}', 's-tools', 'view');
       ${as(E)}; select 'locked=' || string_agg(x, ',') from public.perm_my_locked_technologies() x;
       ${claims(E)}; delete from public.radar_items where id='s-tools'`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("locked=s-tools");
    expect(r.out).toContain("permission_denied:technology");
  });
  test("group quadrant edit grant lets a viewer-group member pass the quadrant guard", async () => {
    const r = await run(
      fixture,
      `${as(A)}; select public.perm_group_set_members(${g("data")}, array['${E}'::uuid]);
       select public.perm_set_quadrant_grant('group', ${g("data")}, 'data', 'edit');
       reset role; select 'eq=' || public.technology_explicit_quadrant('${E}', 'data'), 'other=' || public.technology_explicit_quadrant('${V}', 'data')`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("eq=true");
    expect(r.out).toContain("other=false");
  });
  test("helpers are not callable by visitors", async () => {
    const r = await run(
      fixture,
      `set local role anon; select public.perm_require_service('ai.use')`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("permission denied");
  });
});
