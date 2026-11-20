import { expect, test } from "bun:test";
const A = "a1c00000-0000-4000-8000-000000000001";
const V = "a1c00000-0000-4000-8000-000000000002";
const E = "a1c00000-0000-4000-8000-000000000003";
const setup = `insert into auth.users(id,email,aud,role,instance_id,email_confirmed_at) values ${[A, V, E].map((id, i) => `('${id}','cost${i}@test.invalid','authenticated','authenticated','00000000-0000-0000-0000-000000000000',now())`).join(",")};
delete from public.user_roles where user_id in ('${V}','${E}'); update public.user_roles set role='admin' where user_id='${A}'; insert into public.user_roles(user_id,role) values('${V}','viewer'),('${E}','editor');
insert into public.ai_budget_settings(id,org_monthly_usd,org_daily,org_monthly,user_concurrent,org_concurrent) values(1,100,10000,10000,10,100) on conflict(id) do update set org_monthly_usd=100,org_daily=10000,org_monthly=10000,user_concurrent=10,org_concurrent=100;
insert into public.radar_config(key,value) values('settings','{"requireAdminMfa":false}') on conflict(key) do update set value='{"requireAdminMfa":false}';`;
const asUser = (id: string, aal = "aal2") =>
  `set local role authenticated; select set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated","aal":"${aal}"}',true)`;
const report = `public.ai_cost_report(now()-interval '1 day',now()+interval '1 minute')`;
async function sql(body: string) {
  if (
    !process.env.RADAR_DISPOSABLE_DB?.startsWith("/tmp/radar-db-") ||
    process.env.PGHOST !== process.env.RADAR_DISPOSABLE_DB
  )
    throw new Error("Use isolated database runner");
  const p = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", `begin; ${body}; rollback;`], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return {
    ok: code === 0,
    text: out + err,
    values: out
      .split("\n")
      .filter(
        (l) =>
          l &&
          !/^(BEGIN|ROLLBACK|SET|RESET|INSERT|UPDATE|DELETE|DO)\b/.test(l) &&
          !l.startsWith("{"),
      ),
  };
}
test("financial access denies guest, security viewer, editor and suspended admin", async () => {
  for (const id of [V, E]) {
    for (const q of [
      `select ${report}`,
      "select public.ai_prices_list()",
      "select public.ai_cost_thresholds_set(array[70,85,95])",
      "select public.ai_price_save('m',1,2,now(),'new price')",
    ]) {
      const r = await sql(
        `${setup}; insert into public.security_viewers(user_id,granted_by) values('${V}','${A}'); ${asUser(id)}; ${q}`,
      );
      expect(r.ok, r.text).toBe(false);
    }
  }
  const guest = await sql(`${setup}; set local role anon; select ${report}`);
  expect(guest.ok, guest.text).toBe(false);
  const suspended = await sql(
    `${setup}; update auth.users set banned_until=now()+interval '1 day' where id='${A}'; ${asUser(A)}; select ${report}`,
  );
  expect(suspended.ok, suspended.text).toBe(false);
});
test("admin MFA policy enforced on direct financial RPC", async () => {
  const r = await sql(
    `${setup}; update public.radar_config set value=jsonb_set(value,'{requireAdminMfa}','true') where key='settings'; ${asUser(A, "aal1")}; select ${report}`,
  );
  expect(r.ok, r.text).toBe(false);
});
test("direct ledger reads deny suspended and MFA-ineligible admins", async () => {
  for (const prepare of [
    `update auth.users set banned_until=now()+interval '1 day' where id='${A}'`,
    `update public.radar_config set value=jsonb_set(value,'{requireAdminMfa}','true') where key='settings'`,
  ]) {
    const r = await sql(
      `${setup}; insert into public.ai_usage(user_id,kind,request_key,input_chars,status) values('${A}','assistant','cost-direct-read',1,'ok'); ${prepare}; ${asUser(A, "aal1")}; select count(*) from public.ai_usage`,
    );
    expect(r.ok, r.text).toBe(true);
    expect(r.values).toEqual(["0"]);
  }
});
test("actual estimated unknown and legacy totals are distinct and correctly aggregated", async () => {
  const r =
    await sql(`${setup}; insert into public.ai_usage(user_id,kind,request_key,input_chars,status,cost_usd,cost_basis,provider,model,tokens_in,tokens_out,call_count) values
  ('${A}','assistant','cost-case-01',10,'ok',2,'actual','openrouter','m',100,20,1),('${A}','assistant','cost-case-02',10,'error',3,'estimated','groq','m',200,30,2),('${A}','assistant','cost-case-03',10,'ok',null,'unknown','groq','x',1,1,1),('${A}','assistant','cost-case-04',10,'ok',4,'legacy',null,null,1,1,null);
  ${asUser(A)}; select (${report}->'summary'->>'actual_usd'); select (${report}->'summary'->>'estimated_usd'); select (${report}->'summary'->>'legacy_usd'); select (${report}->'summary'->>'unknown_requests'); select (${report}->'summary'->>'average_known_usd'); select (${report}->'summary'->>'input_tokens');`);
  expect(r.ok, r.text).toBe(true);
  expect(r.values.map(Number)).toEqual([2, 3, 4, 1, 3, 302]);
});
test("filtering and bounded pagination preserve counts", async () => {
  const r =
    await sql(`${setup}; insert into public.ai_usage(user_id,kind,request_key,input_chars,status,provider,model) values('${A}','assistant','filter-case-01',10,'ok','groq','m'),('${V}','assistant','filter-case-02',10,'error','openrouter','x'); ${asUser(A)};
  select (public.ai_cost_report(now()-interval '1 day',now()+interval '1 minute','groq','m','${A}','ok')->'summary'->>'requests');
  select jsonb_array_length(public.ai_cost_report(now()-interval '1 day',now()+interval '1 minute',_limit=>1)->'rows');`);
  expect(r.ok, r.text).toBe(true);
  expect(r.values).toEqual(["1", "1"]);
  const bad = await sql(
    `${setup}; ${asUser(A)}; select public.ai_cost_report(now()-interval '2 years',now())`,
  );
  expect(bad.ok).toBe(false);
});
test("pricing version writes audited and history cannot change", async () => {
  const r = await sql(
    `${setup}; ${asUser(A)}; do $$ begin perform public.ai_price_save('cost/model',1,2,now(),'Provider pricing update'); end $$; reset role; select count(*) from public.ai_price_versions where model='cost/model'; select count(*) from public.admin_activity where action='ai.price_updated' and target='cost/model';`,
  );
  expect(r.ok, r.text).toBe(true);
  expect(r.values).toEqual(["1", "1"]);
  for (const q of [
    "update public.ai_price_versions set input_usd_per_mtok=9",
    "delete from public.ai_price_versions",
    "truncate public.ai_price_versions",
  ]) {
    const x = await sql(
      `${setup}; ${asUser(A)}; do $$ begin perform public.ai_price_save('cost/model',1,2,now(),'Provider pricing update'); end $$; reset role; ${q}`,
    );
    expect(x.ok, x.text).toBe(false);
  }
});
test("admission pins effective pricing, settlement releases hold once", async () => {
  const r =
    await sql(`${setup}; ${asUser(A)}; do $$ begin perform public.ai_price_save('cost/model',1,10,now(),'Initial provider price'); perform public.ai_price_save('cost/model',9,90,now()+interval '1 day','Future provider price'); end $$; reset role;
  do $$ declare g jsonb; u uuid; begin g:=public.ai_begin_attributed('${A}','assistant','cost-reserve-01',300,'cost/model','groq',false); if g->>'ok'<>'true' then raise exception 'gate refused %',g; end if; u:=(g->>'id')::uuid;
    if (select price_out_per_mtok from public.ai_usage where id=u)<>10 then raise exception 'wrong effective price'; end if;
    update public.ai_model_prices set input_usd_per_mtok=99,output_usd_per_mtok=99 where model='cost/model';
    perform public.ai_finish_observed(u,'ok',10,40,100,10,null,null,false,array['req-123'],1);
    perform public.ai_finish_observed(u,'ok',10,40,999,999,99,null,false,array['req-changed'],1);
  end $$;
  select cost_usd from public.ai_usage where request_key='cost-reserve-01'; select cost_hold_usd from public.ai_usage where request_key='cost-reserve-01'; select cost_basis from public.ai_usage where request_key='cost-reserve-01'; select provider from public.ai_usage where request_key='cost-reserve-01';`);
  expect(r.ok, r.text).toBe(true);
  expect(r.values).toEqual(["0.000200", "0.000000", "estimated", "groq"]);
});
test("unknown costs stay null without a price and no dollar limit", async () => {
  const r = await sql(`${setup}; update public.ai_budget_settings set org_monthly_usd=0 where id=1;
  do $$ declare g jsonb; begin g:=public.ai_begin_attributed('${A}','assistant','cost-unknown-01',10,'never-priced','groq',false); perform public.ai_finish_observed((g->>'id')::uuid,'ok',10,10,2,2,null,null,false,'{}',1); end $$;
  select cost_usd is null from public.ai_usage where request_key='cost-unknown-01'; select cost_basis from public.ai_usage where request_key='cost-unknown-01';`);
  expect(r.ok, r.text).toBe(true);
  expect(r.values).toEqual(["t", "unknown"]);
});
test("internal accounting helpers remain service-only", async () => {
  for (const id of [A, V, E]) {
    const r = await sql(
      `${setup}; ${asUser(id)}; select public.ai_begin_attributed('${A}','assistant','bypass-case',10,'m','groq',false)`,
    );
    expect(r.ok, r.text).toBe(false);
  }
  const r = await sql(
    `select has_function_privilege('authenticated','public.ai_finish_observed(uuid,text,integer,integer,integer,integer,numeric,text,boolean,text[],integer)','execute'); select has_function_privilege('service_role','public.ai_finish_observed(uuid,text,integer,integer,integer,integer,numeric,text,boolean,text[],integer)','execute');`,
  );
  expect(r.values).toEqual(["f", "t"]);
});
test("warning thresholds default 70 85 95 and updates are audited", async () => {
  const r = await sql(
    `${setup}; select array_to_string(warning_thresholds,',') from public.ai_budget_settings where id=1; ${asUser(A)}; select public.ai_cost_thresholds_set(array[60,80,90]); reset role; select array_to_string(warning_thresholds,',') from public.ai_budget_settings where id=1; select count(*) from public.admin_activity where action='ai.warning_thresholds_updated';`,
  );
  expect(r.ok, r.text).toBe(true);
  expect(r.values).toEqual(["70,85,95", "60,80,90", "1"]);
});
