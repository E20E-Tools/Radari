// R22 team usage + Hold report (rehearsal). Runs only in disposable local Postgres.
import { describe, expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

const isolated =
  isDisposableDatabase(process.env) && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB;
async function run(body: string) {
  if (!isolated) throw new Error("R22 tests require the disposable database runner");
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

const A = "a2200000-0000-4000-8000-000000000001"; // admin
const O = "a2200000-0000-4000-8000-000000000002"; // team owner, no role row
const V = "a2200000-0000-4000-8000-000000000003"; // other signed-in user
const E = "a2200000-0000-4000-8000-000000000004"; // editor
const T = "b2200000-0000-4000-8000-000000000001";
const setup = `insert into auth.users(id, email, aud, role, instance_id) values
  ('${A}','admin@r22.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000'),
  ('${O}','owner@r22.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000'),
  ('${V}','viewer@r22.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000'),
  ('${E}','editor@r22.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000');
  delete from public.user_roles where user_id in ('${O}','${V}','${E}');
  update public.user_roles set role='admin' where user_id='${A}';
  insert into public.user_roles(user_id, role) values ('${E}','editor');
  insert into public.radar_items(id, data, sort) values
   ('r22-a','{"name":"R22 A","ring":"trial","quadrant":"tools","teamsUsing":"Payments, Search"}',1),
   ('r22-b','{"name":"R22 B","ring":"assess","quadrant":"tools"}',2),
   ('r22-c','{"name":"R22 C","ring":"assess","quadrant":"tools","nextReviewDate":"2027-01-01"}',3);
  insert into public.teams(id,name,owner_user_id) values ('${T}','Payments','${O}')`;
const as = (id: string) =>
  `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated","aal":"aal2"}', true)`;

describe.skipIf(!isolated)("R22 team usage", () => {
  test("only admins create teams; events logged", async () => {
    const r =
      await run(`${setup}; ${as(A)}; select public.team_upsert(null,'Search','${V}') is not null;
      reset role; select count(*) from public.team_usage_events where action='team.create';`);
    expect(r.ok).toBe(true);
    expect(r.out.split(/\r?\n/)).toContain("1");
    const denied = await run(`${setup}; ${as(E)}; select public.team_upsert(null,'X Team',null);`);
    expect(denied.ok).toBe(false);
    expect(denied.out).toContain("admins only");
  });

  test("team owner sets own usage; others cannot; direct writes denied", async () => {
    const own = await run(`${setup}; ${as(O)}; select public.team_usage_set('${T}','r22-a','using');
      select status from public.team_usage;`);
    expect(own.ok).toBe(true);
    expect(own.out).toContain("using");
    const other = await run(
      `${setup}; ${as(V)}; select public.team_usage_set('${T}','r22-a','using');`,
    );
    expect(other.ok).toBe(false);
    expect(other.out).toContain("only admins or the team owner");
    const direct = await run(`${setup}; ${as(O)};
      insert into public.team_usage(team_id,item_id,status) values ('${T}','r22-a','using');`);
    expect(direct.ok).toBe(false);
    expect(direct.out).toContain("permission denied");
  });

  test("anonymous cannot read teams", async () => {
    const r = await run(`${setup}; set local role anon; select count(*) from public.teams;`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("permission denied");
  });

  test("suggestions match legacy text, admin only", async () => {
    const r = await run(
      `${setup}; ${as(A)}; select item_id||':'||team_name from public.team_usage_suggestions();`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("r22-a:Payments");
    expect(r.out).not.toContain("Search");
    const denied = await run(`${setup}; ${as(O)}; select * from public.team_usage_suggestions();`);
    expect(denied.ok).toBe(false);
  });

  test("moving a used item to Hold notifies the owner; report lists it", async () => {
    const r = await run(`${setup}; ${as(O)}; select public.team_usage_set('${T}','r22-a','using');
      reset role; update public.radar_items set data = data || '{"ring":"hold"}' where id='r22-a';
      select count(*) from public.notifications where user_id='${O}' and kind='team_hold';
      ${as(E)}; select kind||':'||item_id from public.hold_compliance_report() order by 1;`);
    expect(r.ok).toBe(true);
    const lines = r.out.split(/\r?\n/);
    expect(lines).toContain("1");
    expect(lines).toContain("hold_usage:r22-a");
    expect(lines).toContain("assess_no_review:r22-b");
    expect(lines).not.toContain("assess_no_review:r22-c");
  });

  test("report is denied to accounts without an active role", async () => {
    const r = await run(`${setup}; ${as(V)}; select * from public.hold_compliance_report();`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("role holders only");
  });
  test("team_usage feature switch is registered, on, signed_in, keeping live keys", async () => {
    const r =
      await run(`select 'flag=' || enabled || '|' || audience from public.feature_flags where key='team_usage';
      select 'dupes=' || count(*) - count(distinct key) from public.feature_registry_defaults;`);
    expect(r.ok).toBe(true);
    expect(r.out).toContain("flag=true|signed_in");
    expect(r.out).toContain("dupes=0");
  });
});
