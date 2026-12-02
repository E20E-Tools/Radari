import { describe, test, expect } from "bun:test";
async function run(sql: string) {
  const p = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", `begin; ${sql}; rollback;`], {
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
const hasDb = Boolean(process.env.PGHOST) && (await run("select 1 from auth.users limit 1")).ok;
const A = "aaaaaa25-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  E = "eeeeee25-eeee-4eee-8eee-eeeeeeeeeeee";
const setup = `insert into auth.users(id,email,aud,role,instance_id) values('${A}','feature-admin@t.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000'),('${E}','feature-editor@t.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000'); update public.user_roles set role='admin' where user_id='${A}'; update public.user_roles set role='editor' where user_id='${E}'`;
const as = (id: string, aal = "aal1") =>
  `set local role authenticated; select set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated","aal":"${aal}"}',true)`;
const toggle = `select public.feature_flag_set('[{"key":"compare","enabled":false,"audience":"everyone"}]','Test reason')`;
describe.skipIf(!hasDb)("service switch database permissions", () => {
  test("visitor cannot change switches", async () => {
    const r = await run(`set local role anon; ${toggle}`);
    expect(r.out).toContain("permission denied");
  });
  test("editor cannot change switches", async () => {
    const r = await run(`${setup};${as(E)};${toggle}`);
    expect(r.out).toContain("not_authorized");
  });
  test("admin batch records one event and audit with exact reason", async () => {
    const r = await run(
      `${setup};${as(A)};${toggle};reset role;select count(*) from public.feature_flag_events where key='compare' and reason='Test reason' and actor='${A}' and old_enabled and not new_enabled; select count(*) from public.admin_activity where action='feature.toggle' and target='compare'`,
    );
    expect(r.ok).toBe(true);
    expect(r.out.split(/\r?\n/).filter((x) => x === "1")).toHaveLength(2);
  });
  for (const key of ["radar_home", "tech_detail", "governance_center", "appearance", "backups"])
    test(`core ${key} refused`, async () => {
      const r = await run(
        `${setup};${as(A)};select public.feature_flag_set('[{"key":"${key}","enabled":false,"audience":"admins"}]','Test reason')`,
      );
      expect(r.out).toContain("core_feature");
    });
  test("reason under five characters refused", async () => {
    const r = await run(
      `${setup};${as(A)};select public.feature_flag_set('[{"key":"compare","enabled":false,"audience":"everyone"}]','four')`,
    );
    expect(r.out).toContain("reason_required");
  });
  test("MFA requirement checked in database", async () => {
    const r = await run(
      `${setup};insert into public.radar_config(key,value) values('settings','{"requireAdminMfa":true}') on conflict(key) do update set value=excluded.value;${as(A)};${toggle}`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toMatch(/mfa_required|not_authorized/);
  });
  test("history immutable even to privileged caller", async () => {
    const r = await run(
      `${setup};${as(A)};${toggle};reset role;update public.feature_flag_events set reason='forged' where key='compare'`,
    );
    expect(r.out).toContain("immutable_feature_history");
  });
  test("public flags cannot expose actor or reason", async () => {
    const r = await run(`set local role anon;select reason from public.feature_flags`);
    expect(r.out).toContain("permission denied");
  });
  test("AI disabled uses no budget", async () => {
    const r = await run(
      `insert into public.feature_flags(key,enabled) values('ai',false);set local role service_role;select public.ai_begin('${A}','assistant','feature-test',1)->>'code';reset role;select count(*) from public.ai_usage`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("feature_disabled");
    expect(r.out.split(/\r?\n/)).toContain("0");
  });
  test("Requests off blocks direct request RPC", async () => {
    const r = await run(
      `${setup};insert into public.feature_flags(key,enabled) values('requests',false);${as(E)};select public.submit_technology_request('add','','{}')`,
    );
    expect(r.out).toContain("feature_disabled");
  });
  test("Follows off blocks direct writes and weekly digest", async () => {
    const r = await run(
      `${setup};insert into public.feature_flags(key,enabled) values('follows',false);select public.feature_enabled('weekly_digest');${as(E)};insert into public.user_follows(user_id,item_ids) values('${E}','{}')`,
    );
    expect(r.out.split(/\r?\n/)).toContain("f");
    expect(r.out).toContain("feature_disabled");
  });
  test("Re-enabling restores service access with retained data", async () => {
    const r = await run(
      `${setup};insert into public.saved_views(owner_id,name,team,filters) values('${A}','Retained','','{}');${as(A)};${toggle};select public.feature_flag_set('[{"key":"compare","enabled":true,"audience":"everyone"}]','Restore access');reset role;select public.feature_allowed('compare','${A}');select count(*) from public.saved_views where name='Retained'`,
    );
    expect(r.ok).toBe(true);
    expect(r.out.split(/\r?\n/)).toContain("t");
    expect(r.out.split(/\r?\n/)).toContain("1");
  });
});
