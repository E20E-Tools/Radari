// Users & permissions P1+P2 (drizzle 0099_perm_foundation.sql) on a disposable Postgres; every case rolls back.
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { isDisposableDatabase } from "../../scripts/disposable-db";

const pending = new URL("../../drizzle/migrations/0099_perm_foundation.sql", import.meta.url);
const sql = existsSync(pending) ? readFileSync(pending, "utf8") : "";
const isolated =
  isDisposableDatabase(process.env) && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB;
async function run(body: string) {
  if (!isolated) throw new Error("requires the disposable database runner");
  const p = Bun.spawn(
    ["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", `begin; ${sql}; ${body}; rollback;`],
    {
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  if (code !== 0) console.log(err.slice(0, 800));
  return { ok: code === 0, out: out + err };
}
const A = "d1000000-0000-4000-8000-000000000001";
const E = "d1000000-0000-4000-8000-000000000002";
const V = "d1000000-0000-4000-8000-000000000003";
const N = "d1000000-0000-4000-8000-000000000004";
const user = (id: string, role: string) =>
  `insert into auth.users(id, email, aud, role, instance_id) values ('${id}', '${id}@t.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'); update public.user_roles set role='${role}' where user_id='${id}'`;
const as = (id: string) =>
  `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated"}', true)`;
const check = (c: string) =>
  `do $$ begin if not (${c}) then raise exception 'assert failed: %', ${`$q$${c.replace(/\$/g, "")}$q$`}; end if; end $$`;
const fixture = `${user(A, "admin")}; ${user(E, "editor")}; ${user(V, "viewer")}; ${user(N, "viewer")};
  insert into public.radar_config(key, value) values ('categories', '[{"id":"tools","name":"Tools"},{"id":"data","name":"Data"}]') on conflict (key) do update set value = excluded.value;
  insert into public.radar_items(id, data, sort) values ('p-tools', '{"id":"p-tools","name":"T","ring":"adopt","quadrant":"tools"}', 1), ('p-data', '{"id":"p-data","name":"D","ring":"adopt","quadrant":"data"}', 2) on conflict (id) do nothing`;
const pass = async (b: string) => {
  const r = await run(`${fixture}; ${b}`);
  expect(r.out).not.toContain("assert failed");
  expect(r.ok).toBe(true);
};

describe.skipIf(!isolated)("perm foundation", () => {
  test("every quadrant gets a same-named group with no members", () =>
    pass(`${check(`(select count(*) from public.perm_groups where auto_created and name in ('Tools','Data')) = 2`)};
      ${check(`not exists (select 1 from public.perm_group_members)`)}`));
  test("renaming and removing quadrants syncs auto groups", () =>
    pass(`update public.radar_config set value='[{"id":"tools","name":"Toolbox"}]' where key='categories';
      ${check(`exists (select 1 from public.perm_groups where name='Toolbox' and quadrant_id='tools')`)};
      ${check(`not exists (select 1 from public.perm_groups where quadrant_id='data')`)}`));
  test("legacy baseline unchanged without grants", () =>
    pass(`${check(`public.perm_can_quadrant('${E}','data',true) and not public.perm_can_quadrant('${V}','data',true) and public.perm_can_quadrant('${V}','data',false)`)};
      ${check(`public.perm_service_level('${E}','technologies.edit')='write' and public.perm_service_level('${V}','manage.users')='none' and public.perm_service_level('${A}','manage.users')='admin'`)}`));
  test("group edit grant lets a viewer edit only that quadrant, also through the item guard", () =>
    pass(`insert into public.perm_group_members(group_id,user_id) select id,'${N}' from public.perm_groups where quadrant_id='tools';
      insert into public.perm_group_quadrants(group_id,quadrant_id,can_edit) select id,'tools',true from public.perm_groups where quadrant_id='tools';
      ${check(`public.can_edit_quadrant('${N}','tools') and not public.can_edit_quadrant('${N}','data')`)};
      ${check(`public.perm_can_technology('${N}','p-tools',true) and not public.perm_can_technology('${N}','p-data',true)`)}`));
  test("explicit none blocks an editor; expired grants are ignored", () =>
    pass(`insert into public.perm_service_grants values ('user','${E}','trends.view','none',null), ('user','${V}','ai.use','write', now() - interval '1 day');
      ${check(`public.perm_service_level('${E}','trends.view')='none' and public.perm_service_level('${V}','ai.use')='read'`)}`));
  test("direct technology grant overrides quadrant", () =>
    pass(`insert into public.perm_user_technologies(user_id,item_id,can_edit) values ('${V}','p-data',true);
      ${check(`public.perm_can_technology('${V}','p-data',true) and not public.perm_can_technology('${V}','p-tools',true)`)}`));
  test("users cannot query another user's permissions or write perm tables", async () => {
    const r = await run(
      `${fixture}; ${as(V)}; ${check(`public.perm_service_level('${E}','technologies.edit')='none'`)}; insert into public.perm_group_members(group_id,user_id) select id,'${V}' from public.perm_groups limit 1`,
    );
    expect(r.out).not.toContain("assert failed");
    expect(r.out).toContain("permission denied");
  });
  test("sync requires an active admin", async () => {
    const r = await run(`${fixture}; ${as(E)}; select public.perm_sync_quadrant_groups()`);
    expect(r.out).toContain("forbidden");
  });
});
