// Requests rebuild (0097): owner withdraw/edit, edit/remove types, append-only decision log.
import { describe, expect, test } from "bun:test";

async function run(body: string) {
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
    out: (out + err)
      .replace(/\r\n/g, "\n")
      .trim()
      .replace(/\nROLLBACK$/, ""),
  };
}
const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);
const hasDb = isolated && (await run("select 1")).ok;

const OWNER = "c3c3c3c3-0000-4000-8000-000000000001";
const OTHER = "c3c3c3c3-0000-4000-8000-000000000002";
const ADMIN = "c3c3c3c3-0000-4000-8000-000000000003";
const REQ = "'d4d4d4d4-0000-4000-8000-000000000001'::uuid";
const as = (id: string) =>
  `reset role; set local role authenticated; select set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated","aal":"aal2"}',true);`;
const seed = `
  do $$ begin
   -- The baseline snapshot predates this unchanged eligibility helper; stand in only when absent.
   if to_regprocedure('public.request_owner_eligible(uuid)') is null then
    execute 'create function public.request_owner_eligible(_uid uuid) returns boolean language sql stable security definer set search_path to public, pg_temp as $f$ select exists(select 1 from public.user_roles where user_id=_uid) $f$';
    execute 'grant execute on function public.request_owner_eligible(uuid) to authenticated';
   end if;
  end $$;
  insert into auth.users(id,email,aud,role) values
   ('${OWNER}','rb-owner@example.invalid','authenticated','authenticated'),
   ('${OTHER}','rb-other@example.invalid','authenticated','authenticated'),
   ('${ADMIN}','rb-admin@example.invalid','authenticated','authenticated');
  delete from public.user_roles where user_id in ('${OWNER}','${OTHER}','${ADMIN}');
  insert into public.user_roles(user_id,role) values ('${OWNER}','viewer'),('${OTHER}','viewer'),('${ADMIN}','admin');
  insert into public.radar_config(key,value) values('categories','[{"id":"tools","name":"Tools"}]') on conflict(key) do update set value=excluded.value;
  insert into public.radar_config(key,value) values('settings','{}') on conflict(key) do nothing;
  insert into public.governance_policy default values on conflict do nothing;
  update public.feature_flags set enabled=true where key='requests';
  insert into public.radar_items(id,data,sort) values('rb-tech','{"id":"rb-tech","name":"RB Tech","quadrant":"tools","ring":"trial","description":"old"}',0) on conflict (id) do nothing;
  insert into public.technology_requests(id,user_id,kind,payload,status) values
   (${REQ},'${OWNER}','add',jsonb_build_object('name','RB new','quadrant','tools','ring','assess','reason','r','description','d','opportunities','o','requesterName','n','department','x'),'pending');`;
const rev = `(select revision from public.technology_requests where id=${REQ})`;

describe.skipIf(!hasDb)("requests rebuild", () => {
  test("owner withdraws an open request; status and decision log recorded", async () => {
    const r = await run(
      `${seed};${as(OWNER)}select public.request_withdraw(${REQ},'No longer needed',${rev});reset role;select status||':'||(select count(*) from public.request_decisions where request_id=${REQ} and action='withdraw') from public.technology_requests where id=${REQ}`,
    );
    expect(r.out.split(/\r?\n/).pop()).toBe("withdrawn:1");
  });
  test("another user cannot withdraw it", async () => {
    const r = await run(`${seed};${as(OTHER)}select public.request_withdraw(${REQ},'x',1)`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("Request not found");
  });
  test("withdraw requires a reason", async () => {
    const r = await run(`${seed};${as(OWNER)}select public.request_withdraw(${REQ},' ',1)`);
    expect(r.out).toContain("A reason is required");
  });
  test("owner edit revalidates and keeps the request pending", async () => {
    const r = await run(
      `${seed};${as(OWNER)}select public.request_update(${REQ},jsonb_build_object('name','RB new 2','quadrant','tools','ring','trial','reason','r2','description','d','opportunities','o','requesterName','n','department','x'),${rev});reset role;select payload->>'ring' from public.technology_requests where id=${REQ}`,
    );
    expect(r.out.split(/\r?\n/).pop()).toBe("trial");
  });
  test("remove request needs only reason and requester details", async () => {
    const r = await run(
      `${seed};${as(OWNER)}create temp table t2 as select public.submit_technology_request('remove','rb-tech','{"requesterName":"n","department":"x","reason":"retire"}'::jsonb) id;reset role;select kind from public.technology_requests where id=(select id from t2)`,
    );
    expect(r.out.split(/\r?\n/).pop()).toBe("remove");
  });
  test("edit request rejects fields outside the allowed list", async () => {
    const r = await run(
      `${seed};${as(OWNER)}select public.submit_technology_request('edit','rb-tech','{"requesterName":"n","department":"x","reason":"r","changes":{"ring":"hold"}}'::jsonb)`,
    );
    expect(r.out).toContain("Invalid change");
  });
  test("approved edit applies only descriptive fields through request_act publish", async () => {
    const r = await run(
      `${seed};${as(OWNER)}create temp table t as select public.submit_technology_request('edit','rb-tech','{"requesterName":"n","department":"x","reason":"r","changes":{"description":"new text"}}'::jsonb) id;grant select on t to authenticated;${as(ADMIN)}select public.request_act((select id from t),'approve','ok',(select revision from public.technology_requests where id=(select id from t)));select public.request_act((select id from t),'publish','go',(select revision from public.technology_requests where id=(select id from t)));reset role;select data->>'description'||':'||(data->>'ring') from public.radar_items where id='rb-tech'`,
    );
    expect(r.out.split(/\r?\n/).pop()).toBe("new text:trial");
  });
  test("non-admin cannot approve", async () => {
    const r = await run(`${seed};${as(OTHER)}select public.request_act(${REQ},'approve','ok',1)`);
    expect(r.ok).toBe(false);
  });
});
