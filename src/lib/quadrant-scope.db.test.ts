// Per-quadrant editor permissions. Each scenario runs only in disposable local Postgres.
import { describe, expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

const isolated =
  isDisposableDatabase(process.env) && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB;
async function run(body: string) {
  if (!isolated) throw new Error("Quadrant tests require the disposable database runner");
  const p = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", `begin; ${body}; rollback;`], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { ok: code === 0, out: out + err };
}
const hasDb = isolated;

const E = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const O = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const user = (id: string, role: string) =>
  `insert into auth.users(id, email, aud, role, instance_id) values ('${id}', '${id}@t.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'); update public.user_roles set role='${role}' where user_id='${id}'`;
const as = (id: string) =>
  `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated"}', true)`;
const items = `insert into public.radar_config(key, value) values ('categories', '[{"id":"tools"},{"id":"data"}]') on conflict (key) do update set value = excluded.value;
  insert into public.radar_items(id, data, sort) values ('q-tools', '{"id":"q-tools","name":"T","ring":"adopt","quadrant":"tools"}', 1), ('q-data', '{"id":"q-data","name":"D","ring":"adopt","quadrant":"data"}', 2)`;

describe.skipIf(!hasDb)("per-quadrant editor permissions", () => {
  const fixture = `${user(A, "admin")}; ${user(E, "editor")}; ${user(O, "editor")}; ${items};
    insert into public.editor_quadrants(user_id,quadrant,granted_by) values ('${E}','tools','${A}'),('${O}','data','${A}')`;
  const check = (condition: string) =>
    `do $$ begin if not (${condition}) then raise exception 'scope assertion failed'; end if; end $$`;
  for (const [who, count] of [
    [E, 1],
    [O, 1],
    [A, 2],
  ] as const)
    test(`${who === A ? "admin sees both scopes" : "editor sees only own scope"}`, async () => {
      const r =
        await run(`${fixture}; ${as(who)}; ${check(`(select count(*)=${count} from public.editor_quadrants where user_id in ('${E}','${O}'))`)};
        ${who === A ? "" : check(`not exists(select 1 from public.editor_quadrants where user_id <> '${who}')`)}`);
      expect(r.out).not.toContain("scope assertion failed");
      expect(r.ok).toBe(true);
    });
  test("anonymous cannot read scope rows", async () => {
    const r = await run(
      `${fixture}; set local role anon; set local request.jwt.claims='{}'; select * from public.editor_quadrants`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("permission denied for table editor_quadrants");
  });
  for (const role of ["editor", "admin"])
    for (const op of ["insert", "update", "delete"])
      test(`${role} cannot directly ${op} another editor scope; grants and audit remain unchanged`, async () => {
        const mutation =
          op === "insert"
            ? `insert into public.editor_quadrants(user_id,quadrant) values ('${O}','tools')`
            : op === "update"
              ? `update public.editor_quadrants set quadrant='tools' where user_id='${O}'`
              : `delete from public.editor_quadrants where user_id='${O}'`;
        const r =
          await run(`${fixture}; create temp table before_scope as select jsonb_agg(to_jsonb(t) order by user_id,quadrant) data from public.editor_quadrants t;
          create temp table before_audit as select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') data from public.admin_activity t;
          ${as(role === "admin" ? A : E)};
          do $$ begin ${mutation}; raise exception 'expected denial'; exception when insufficient_privilege then null; end $$;
          reset role; ${check(`(select data=(select jsonb_agg(to_jsonb(t) order by user_id,quadrant) from public.editor_quadrants t) from before_scope)`)};
          ${check(`(select data=(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from public.admin_activity t) from before_audit)`)}`);
        expect(r.out).not.toContain("scope assertion failed");
        expect(r.ok).toBe(true);
      });
  test("editor cannot change another editor scope through assignment RPC", async () => {
    const r = await run(`${fixture}; ${as(E)};
      do $$ begin perform public.editor_quadrants_set('${O}',array['tools']); raise exception 'expected denial'; exception when insufficient_privilege then if SQLERRM <> 'forbidden' then raise; end if; end $$;
      reset role; ${check(`exists(select 1 from public.editor_quadrants where user_id='${O}' and quadrant='data') and not exists(select 1 from public.editor_quadrants where user_id='${O}' and quadrant='tools')`)}`);
    expect(r.ok).toBe(true);
  });
  test("an editor limited to Tools cannot change a Data technology", async () => {
    const r = await run(
      `${user(E, "editor")}; ${items}; insert into public.editor_quadrants(user_id, quadrant) values ('${E}', 'tools'); ${as(E)}; select public.radar_mutate_item('update','{"id":"q-data","name":"Updated D","ring":"adopt","quadrant":"data"}',1,'Scope test','manage')`,
    );
    expect(r.out).toContain("quadrant_not_allowed");
  });
  test("the same editor can change a Tools technology", async () => {
    const r = await run(
      `${user(E, "editor")}; ${items}; insert into public.editor_quadrants(user_id, quadrant) values ('${E}', 'tools'); ${as(E)}; select public.radar_mutate_item('update','{"id":"q-tools","name":"Updated T","ring":"adopt","quadrant":"tools"}',1,'Scope test','manage')`,
    );
    expect(r.ok).toBe(true);
  });
  test("an editor cannot move a technology into a quadrant they do not hold", async () => {
    const r = await run(
      `${user(E, "editor")}; ${items}; insert into public.editor_quadrants(user_id, quadrant) values ('${E}', 'tools'); ${as(E)}; select public.radar_mutate_item('update','{"id":"q-tools","name":"T","ring":"adopt","quadrant":"data"}',1,'Scope test','manage')`,
    );
    expect(r.out).toContain("quadrant_not_allowed");
  });
  test("an editor with no assigned quadrants keeps access to all", async () => {
    const r = await run(
      `${user(E, "editor")}; ${items}; ${as(E)}; select public.radar_mutate_item('update','{"id":"q-data","name":"Updated D","ring":"adopt","quadrant":"data"}',1,'Scope test','manage')`,
    );
    expect(r.ok).toBe(true);
  });
  test("only admins can assign quadrants", async () => {
    const r = await run(
      `${user(E, "editor")}; ${items}; ${as(E)}; select public.editor_quadrants_set('${E}', array['data'])`,
    );
    expect(r.out).toContain("forbidden");
  });
  test("an admin can assign quadrants", async () => {
    const r = await run(
      `${user(A, "admin")}; ${user(E, "editor")}; ${items}; ${as(A)}; select public.editor_quadrants_set('${E}', array['data'])`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("1");
  });
});
