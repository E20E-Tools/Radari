import { describe, expect, test } from "bun:test";

const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);
async function run(sql: string) {
  if (!isolated) throw new Error("Disposable database required");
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
const U = "acacac37-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ID = "bcbcbc37-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const setup = (role = "viewer") => `
  insert into auth.users(id,email,aud,role) values('${U}','ai-local@example.invalid','authenticated','authenticated');
  update public.user_roles set role='${role}' where user_id='${U}';
  insert into public.ai_budget_settings(id) values(1);
  insert into public.ai_provider_settings(id,model) values(1,'priced/model') on conflict(id) do update set model='priced/model';
  insert into public.ai_model_prices(model,input_usd_per_mtok,output_usd_per_mtok) values('priced/model',0,0) on conflict(model) do nothing;
  insert into public.feature_flags(key,enabled) values('ai',true) on conflict(key) do update set enabled=true;
  insert into public.ai_usage(id,user_id,kind,request_key,input_chars) values('${ID}','${U}','assistant','seed-local',10)`;
const as = (role: string) =>
  role === "anon"
    ? "set local role anon"
    : `set local role authenticated; select set_config('request.jwt.claims','{"sub":"${U}","role":"authenticated","aal":"aal2"}',true)`;
const begin = `select public.ai_begin('${U}','assistant','new-local-request',10)->>'code'`;
const finish = `select public.ai_finish('${ID}','error',1,0,null,null,null,'forged')`;
const service =
  "set local role service_role; select set_config('request.jwt.claims','{\"role\":\"service_role\"}',true)";
const last = (out: string) =>
  out
    .trim()
    .split(/\r?\n/)
    .filter((l) => l !== "ROLLBACK")
    .at(-1);

describe.skipIf(!isolated)("AI usage permissions on disposable database", () => {
  for (const role of ["anon", "viewer", "editor", "admin"]) {
    for (const [label, sql] of [
      ["forge admission", begin],
      ["forge completion or provider failures", finish],
      [
        "call internal budget gate",
        `select public.ai_begin_budget_core('${U}','assistant','forged-local',10)`,
      ],
      [
        "insert usage",
        `insert into public.ai_usage(user_id,kind,request_key,input_chars) values('${U}','assistant','forged-local',10)`,
      ],
      ["update usage", `update public.ai_usage set cost_usd=0,status='ok' where id='${ID}'`],
      ["delete usage", `delete from public.ai_usage where id='${ID}'`],
      ["truncate usage", "truncate public.ai_usage"],
      [
        "modify breaker",
        "update public.ai_budget_settings set breaker_open_until=now()+interval '1 day' where id=1",
      ],
      ["truncate breaker settings", "truncate public.ai_budget_settings"],
      [
        "forge blocked counts",
        "insert into public.ai_usage_blocked(day,code,hits) values(current_date,'busy',100)",
      ],
    ])
      test(`${role} cannot ${label}`, async () => {
        const r = await run(`${setup(role === "anon" ? "viewer" : role)}; ${as(role)}; ${sql}`);
        expect(r.ok).toBe(false);
        expect(r.out).toContain("permission denied");
      });
  }
  for (const role of ["viewer", "editor"]) {
    test(`${role} cannot stop AI through budget settings`, async () => {
      const r = await run(
        `${setup(role)}; ${as(role)}; select public.ai_save_budget('{"org_daily":1}')`,
      );
      expect(r.ok).toBe(false);
      expect(r.out).toContain("forbidden");
    });
    test(`${role} cannot turn off the AI feature`, async () => {
      const r = await run(
        `${setup(role)}; ${as(role)}; select public.feature_flag_set('[{"key":"ai","enabled":false,"audience":"everyone"}]','Unauthorized shutdown')`,
      );
      expect(r.ok).toBe(false);
      expect(r.out).toContain("not_authorized");
    });
  }
  test("denied forged completions preserve full usage and breaker state", async () => {
    const r = await run(`${setup()};
      create temp table before_state as select (select jsonb_agg(to_jsonb(u)) from public.ai_usage u) usage,(select to_jsonb(s) from public.ai_budget_settings s where id=1) settings;
      set local role authenticated;
      do $$ begin perform public.ai_finish('${ID}','error',1,0,null,null,null,'forged'); raise exception 'unexpected success'; exception when insufficient_privilege then null; end $$;
      reset role; select b.usage=(select jsonb_agg(to_jsonb(u)) from public.ai_usage u) and b.settings=(select to_jsonb(s) from public.ai_budget_settings s where id=1) from before_state b`);
    expect(r.ok).toBe(true);
    expect(last(r.out)).toBe("t");
  });
  test("trusted lifecycle still admits and finishes real usage", async () => {
    const r = await run(
      `${setup()}; ${service}; select public.ai_begin('${U}','assistant','valid-local-request',10)->>'ok'; select public.ai_finish('${ID}','ok',20,100,10,20,0.01,null); reset role; select status||':'||cost_usd::text from public.ai_usage where id='${ID}'`,
    );
    expect(r.ok).toBe(true);
    expect(r.out.split(/\r?\n/)).toContain("true");
    expect(last(r.out)).toBe("ok:0.010000");
  });
  for (const role of ["admin", "editor", "viewer"]) {
    for (const [quota, age, code] of [
      ["user_per_minute", "0 seconds", "rate_limited"],
      ["user_daily", "2 minutes", "user_daily_quota"],
      ["user_monthly", "2 minutes", "user_monthly_quota"],
    ])
      test(`${role} ${role === "viewer" ? "retains" : "bypasses"} ${quota}`, async () => {
        const r = await run(
          `${setup(role)}; update public.ai_budget_settings set ${quota}=1 where id=1; update public.ai_usage set status='ok',started_at=now()-interval '${age}' where id='${ID}'; ${service}; select coalesce(public.ai_begin('${U}','assistant','quota-local-request',10)->>'code','allowed')`,
        );
        expect(r.ok).toBe(true);
        expect(last(r.out)).toBe(role === "viewer" ? code : "allowed");
      });
  }
  for (const role of ["admin", "editor"]) {
    for (const [label, change, code] of [
      [
        "site daily quota",
        "update public.ai_budget_settings set org_daily=1 where id=1; update public.ai_usage set status='ok'",
        "org_daily_quota",
      ],
      [
        "site monthly quota",
        "update public.ai_budget_settings set org_monthly=1 where id=1; update public.ai_usage set status='ok'",
        "org_monthly_quota",
      ],
      [
        "site spend",
        "update public.ai_budget_settings set org_monthly_usd=1 where id=1; update public.ai_usage set status='ok',cost_usd=1",
        "org_spend_limit",
      ],
      ["concurrency", "update public.ai_budget_settings set user_concurrent=1 where id=1", "busy"],
      [
        "provider pause",
        "update public.ai_budget_settings set breaker_open_until=now()+interval '2 minutes' where id=1",
        "provider_unavailable",
      ],
      [
        "AI suspension",
        `insert into public.ai_account_blocks(user_id,blocked_until,reason) values('${U}',now()+interval '15 minutes','unsafe_request')`,
        "temporarily_blocked",
      ],
    ])
      test(`${role} remains subject to ${label}`, async () => {
        const r = await run(`${setup(role)}; ${change}; ${service}; ${begin}`);
        expect(r.ok).toBe(true);
        expect(last(r.out)).toBe(code);
      });
  }
  test("admin budget changes stay authorised and audited", async () => {
    const r = await run(
      `${setup("admin")}; ${as("admin")}; select public.ai_save_budget('{"user_daily":200}'); reset role; select user_daily from public.ai_budget_settings; select count(*) from public.admin_activity where action='ai_budget_change' and user_id='${U}'`,
    );
    expect(r.ok).toBe(true);
    expect(r.out.split(/\r?\n/)).toContain("200");
    expect(last(r.out)).toBe("1");
  });
  test("public policy returns live safe settings without private state", async () => {
    const r = await run(
      `${setup()}; update public.ai_budget_settings set user_daily=123 where id=1; set local role anon; select (public.ai_usage_policy()->>'user_daily')='123' and not(public.ai_usage_policy() ?| array['updated_by','updated_at','breaker_open_until','consecutive_failures','api_key','user_id'])`,
    );
    expect(r.ok).toBe(true);
    expect(last(r.out)).toBe("t");
  });
});

describe.skipIf(!isolated)("ai_finish token estimates on disposable database", () => {
  test("missing provider counts are estimated from characters and flagged", async () => {
    const r = await run(
      `${setup()}; ${service}; select public.ai_finish('${ID}','ok',1,41,null,null,null,null,false); select tokens_in||','||tokens_out||','||tokens_estimated from public.ai_usage where id='${ID}'`,
    );
    expect(r.ok).toBe(true);
    expect(last(r.out)).toBe("3,11,true");
  });
  test("reported counts are kept and not flagged; the old 8-argument form still works", async () => {
    const r = await run(
      `${setup()}; ${service}; select public.ai_finish('${ID}','ok',1,4,7,2,null,null); select tokens_in||','||tokens_out||','||tokens_estimated from public.ai_usage where id='${ID}'`,
    );
    expect(r.ok).toBe(true);
    expect(last(r.out)).toBe("7,2,false");
  });
  test("signed-in users cannot call the new form", async () => {
    const r = await run(
      `${setup()}; ${as("admin")}; select public.ai_finish('${ID}','ok',1,0,null,null,null,null,true)`,
    );
    expect(r.ok).toBe(false);
  });
});
