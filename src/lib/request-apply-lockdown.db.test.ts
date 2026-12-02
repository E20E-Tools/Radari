// Phase 1 regression: the internal request-application helper is not a client RPC, and request
// owner paths require an eligible (role-holding, non-suspended, session-policy) account.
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
  // Drop the trailing ROLLBACK tag so callers read the last query result.
  return { ok: code === 0, out: (out + err).trim().replace(/\nROLLBACK$/, "") };
}
const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);
const hasDb = isolated && (await run("select 1")).ok;

const VIEWER = "a1a1a1a1-0000-4000-8000-000000000001";
const EDITOR = "a1a1a1a1-0000-4000-8000-000000000002";
const ADMIN = "a1a1a1a1-0000-4000-8000-000000000003";
const NOROLE = "a1a1a1a1-0000-4000-8000-000000000004";
const as = (id: string) =>
  `reset role; set local role authenticated; select set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated","aal":"aal2"}',true);`;
const seed = `
  insert into auth.users(id,email,aud,role) values
   ('${VIEWER}','p1-viewer@example.invalid','authenticated','authenticated'),
   ('${EDITOR}','p1-editor@example.invalid','authenticated','authenticated'),
   ('${ADMIN}','p1-admin@example.invalid','authenticated','authenticated'),
   ('${NOROLE}','p1-norole@example.invalid','authenticated','authenticated');
  delete from public.user_roles where user_id in ('${VIEWER}','${EDITOR}','${ADMIN}','${NOROLE}');
  insert into public.user_roles(user_id,role) values ('${VIEWER}','viewer'),('${EDITOR}','editor'),('${ADMIN}','admin');
  insert into public.radar_config(key,value) values('categories','[{"id":"tools","name":"Tools"},{"id":"data","name":"Data"}]') on conflict(key) do update set value=excluded.value;
  insert into public.radar_config(key,value) values('settings','{}') on conflict(key) do nothing;
  insert into public.governance_policy default values on conflict do nothing;
  update public.feature_flags set enabled=true where key='requests';
  insert into public.technology_requests(id,user_id,kind,payload,status) values
   ('b2b2b2b2-0000-4000-8000-000000000001','${VIEWER}','add',
    jsonb_build_object('name','P1 fixture','quadrant',(select value->0->>'id' from public.radar_config where key='categories'),'ring','assess','reason','r','description','d','opportunities','o','requesterName','n','department','x'),'pending');`;
const REQ = "'b2b2b2b2-0000-4000-8000-000000000001'::uuid";
const count = `reset role; select count(*) from public.radar_items where data->>'name'='P1 fixture';`;

describe.skipIf(!hasDb)("request application helper lockdown", () => {
  for (const [label, id] of [
    ["no-role", NOROLE],
    ["viewer", VIEWER],
    ["editor", EDITOR],
    ["admin", ADMIN],
  ] as const) {
    test(`${label} session cannot execute technology_request_apply directly`, async () => {
      const r = await run(`${seed};${as(id)}select public.technology_request_apply(${REQ});`);
      expect(r.ok).toBe(false);
      expect(r.out).toContain("permission denied for function technology_request_apply");
    });
  }

  test("pending request cannot be published and leaves radar untouched", async () => {
    const r = await run(
      `${seed};${as(ADMIN)}select public.request_act(${REQ},'publish','Go',(select revision from public.technology_requests where id=${REQ}));`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("must be approved");
  });

  test("eligible admin approves then publishes once; second publish is refused", async () => {
    const ok = await run(
      `${seed};${as(ADMIN)}select public.request_act(${REQ},'approve','Ok',(select revision from public.technology_requests where id=${REQ}));select public.request_act(${REQ},'publish','Go',(select revision from public.technology_requests where id=${REQ}));${count}`,
    );
    expect(ok.ok, ok.out).toBe(true);
    expect(ok.out.split(/\r?\n/).at(-1)).toBe("1");
    const again = await run(
      `${seed};${as(ADMIN)}select public.request_act(${REQ},'approve','Ok',(select revision from public.technology_requests where id=${REQ}));select public.request_act(${REQ},'publish','Go',(select revision from public.technology_requests where id=${REQ}));select public.request_act(${REQ},'publish','Again',(select revision from public.technology_requests where id=${REQ}));`,
    );
    expect(again.ok).toBe(false);
    expect(again.out).toContain("already published");
  });

  test("eligible viewer can comment on and read their own request", async () => {
    const r = await run(
      `${seed};${as(VIEWER)}select public.request_act(${REQ},'comment','Hello',null);select count(*) from public.technology_requests where id=${REQ};`,
    );
    expect(r.ok, r.out).toBe(true);
    expect(r.out.split(/\r?\n/).at(-1)).toBe("1");
  });

  test("owner whose role was revoked loses request access", async () => {
    const r = await run(
      `${seed};delete from public.user_roles where user_id='${VIEWER}';${as(VIEWER)}select public.request_act(${REQ},'comment','Hello',null);`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("Not allowed");
  });

  test("suspended owner cannot reply or submit", async () => {
    const r = await run(
      `${seed};update auth.users set banned_until=now()+interval '1 day' where id='${VIEWER}';${as(VIEWER)}select public.request_act(${REQ},'comment','Hello',null);`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("Not allowed");
  });

  test("owner failing SSO enforcement is refused", async () => {
    const r = await run(
      `${seed};update public.radar_config set value=value||'{"ssoEnabled":true,"ssoEnforced":true}' where key='settings';${as(VIEWER)}select public.request_act(${REQ},'comment','Hello',null);`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("Not allowed");
  });

  test("signed-in account with no role cannot edit any quadrant", async () => {
    const r = await run(
      `${seed};${as(NOROLE)}select public.can_edit_quadrant('${NOROLE}',(select value->0->>'id' from public.radar_config where key='categories'));`,
    );
    expect(r.ok, r.out).toBe(true);
    expect(r.out.split(/\r?\n/).at(-1)).toBe("f");
  });

  test("unscoped editor may edit any quadrant; scoped editor only theirs", async () => {
    const r = await run(
      `${seed};${as(EDITOR)}select public.can_edit_quadrant('${EDITOR}','tools');reset role;insert into public.editor_quadrants values('${EDITOR}','data');${as(EDITOR)}select public.can_edit_quadrant('${EDITOR}','tools'), public.can_edit_quadrant('${EDITOR}','data');`,
    );
    expect(r.ok, r.out).toBe(true);
    const lines = r.out.split(/\r?\n/).filter((l) => /^[tf](\|[tf])?$/.test(l));
    expect(lines).toEqual(["t", "f|t"]);
  });
});

const SUG = "'c3c3c3c3-0000-4000-8000-000000000001'::uuid";
const aiSeed = `${seed};
  update public.feature_flags set enabled=true where key in ('ai_analyst','requests');
  insert into public.radar_items(id,data,sort) values('p4-kafka','{"id":"p4-kafka","name":"P4 Kafka","quadrant":"data","ring":"trial"}',999);
  insert into public.ai_suggestions(id,kind,status,content,model,provider_host,prompt_version,created_by) values(${SUG},'monthly_ring_review','draft','{}','m','h','v','${ADMIN}');`;
const accept = `select public.ai_suggestion_accept_item(${SUG},'k1','move','p4-kafka','{"ring":"hold","reason":"r","description":"d","opportunities":"o"}')`;

describe.skipIf(!hasDb)("atomic AI suggestion acceptance", () => {
  test("move request uses the technology's real quadrant and retries return one request", async () => {
    const r = await run(
      `${aiSeed};${as(ADMIN)}${accept};${accept};reset role;select count(distinct id), max(payload->>'quadrant'), max(payload->>'name') from public.technology_requests where item_id='p4-kafka';select data->>'ring' from public.radar_items where id='p4-kafka';`,
    );
    expect(r.ok, r.out).toBe(true);
    const lines = r.out.split(/\r?\n/);
    expect(lines.at(-2)).toBe("1|data|P4 Kafka");
    expect(lines.at(-1)).toBe("trial"); // acceptance never edits the radar
  });
  test("dismissal after acceptance is refused", async () => {
    const r = await run(
      `${aiSeed};${as(ADMIN)}${accept};select public.ai_suggestion_review_item(${SUG},'k1','dismissed');`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("already_accepted");
  });
  test("acceptance after dismissal is refused and creates no request", async () => {
    const r = await run(
      `${aiSeed};${as(ADMIN)}select public.ai_suggestion_review_item(${SUG},'k1','dismissed');${accept};`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("already_dismissed");
  });
  test("deleted technology is refused", async () => {
    const r = await run(
      `${aiSeed};delete from public.radar_items where id='p4-kafka';${as(ADMIN)}${accept};`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("technology_not_found");
  });
  test("editor cannot accept suggestions", async () => {
    const r = await run(`${aiSeed};${as(EDITOR)}${accept};`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("forbidden");
  });
});
