// Teams read boundary (rehearsal). Runs only in the disposable local Postgres runner.
// Rule: team names and usage logs stay readable by every signed-in user, while the
// team owner id stays admin-only. Loaded by scripts/db-test.ts together with the team
// tables, the R11 column grants, the R10 privilege sweep and migration 0048, in the
// order those ran on the live database.
import { describe, expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

const isolated =
  isDisposableDatabase(process.env) && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB;

async function run(body: string) {
  if (!isolated) throw new Error("teams boundary tests require the disposable database runner");
  const p = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", `begin; ${body}; rollback;`], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { ok: code === 0, out: (out + err).trim() };
}

const A = "c0480000-0000-4000-8000-000000000001"; // admin
const O = "c0480000-0000-4000-8000-000000000002"; // team owner, no role row
const V = "c0480000-0000-4000-8000-000000000003"; // signed-in user with no role at all
const T = "d0480000-0000-4000-8000-000000000001"; // team
const setup = `insert into auth.users(id, email, aud, role, instance_id) values
  ('${A}','admin@r11b.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000'),
  ('${O}','owner@r11b.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000'),
  ('${V}','member@r11b.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000');
  delete from public.user_roles where user_id in ('${A}','${O}','${V}');
  insert into public.user_roles(user_id, role) values ('${A}','admin');
  insert into public.radar_items(id, data, sort) values
   ('r11b-a','{"name":"R11b A","ring":"trial","quadrant":"tools"}',901);
  insert into public.teams(id,name,owner_user_id) values ('${T}','Boundary Team','${O}');
  insert into public.team_usage(team_id,item_id,status,since,updated_by)
    values ('${T}','r11b-a','using',current_date,'${O}');
  insert into public.team_usage_events(actor, action, team_id, item_id)
    values ('${A}','usage.set','${T}','r11b-a');`;
const as = (id: string) =>
  `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated","aal":"aal2"}', true)`;
const anon = `set local role anon; select set_config('request.jwt.claims', '{"role":"anon"}', true)`;
const last = (r: { out: string }) =>
  r.out
    .split(/\r?\n/)
    .filter((l) => l !== "ROLLBACK")
    .pop();

describe.skipIf(!isolated)("teams read boundary", () => {
  test("any signed-in user can still read team names and usage logs", async () => {
    const r = await run(
      `${setup}; ${as(V)}; select concat_ws(',',
        (select count(*) from public.teams where name='Boundary Team'),
        (select count(*) from public.team_usage where team_id='${T}'))`,
    );
    expect(r.ok).toBe(true);
    expect(last(r)).toBe("1,1");
  });

  test("the team owner id stays out of reach for signed-in non-admins", async () => {
    const r = await run(`${setup}; ${as(V)}; select owner_user_id from public.teams;`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("permission denied");
    const admin = await run(`${setup}; ${as(A)}; select count(*) from public.teams;`);
    expect(admin.ok).toBe(true);
    expect(last(admin)).toBe("1");
  });

  test("visitors read nothing from teams or team usage", async () => {
    for (const sql of [
      `${setup}; ${anon}; select name from public.teams;`,
      `${setup}; ${anon}; select team_id from public.team_usage;`,
    ]) {
      const r = await run(sql);
      expect(r.ok).toBe(false);
      expect(r.out).toContain("permission denied");
    }
  });

  test("both read rules state a real boundary instead of letting everything through", async () => {
    const r = await run(`
      select c.relname||'='||pg_get_expr(p.polqual, p.polrelid)
        from pg_policy p
        join pg_class c on c.oid=p.polrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname in ('teams','team_usage')
          and p.polname in ('teams_read','team_usage_read')
        order by c.relname;`);
    expect(r.ok).toBe(true);
    const lines = r.out.split(/\r?\n/).filter((l) => l && l !== "BEGIN" && l !== "ROLLBACK");
    expect(lines.length).toBe(2);
    for (const line of lines) {
      expect(line).toContain("auth.uid");
      expect(line.endsWith("=true")).toBe(false);
    }
  });

  test("usage history stays admin-only while usage logs stay shared", async () => {
    const member = await run(`${setup}; ${as(V)}; select count(*) from public.team_usage_events;`);
    expect(member.ok).toBe(true);
    expect(last(member)).toBe("0");
    const admin = await run(
      `${setup}; ${as(A)}; select count(*) from public.team_usage_events where action='usage.set';`,
    );
    expect(admin.ok).toBe(true);
    expect(last(admin)).toBe("1");
  });
});
