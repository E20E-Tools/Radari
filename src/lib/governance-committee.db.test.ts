// Governance committee: access, immutability, apply-to-radar and feature switch. Disposable Postgres only.
import { describe, expect, test } from "bun:test";
import { CAN_EDIT_ITEMS_RPC } from "./committee";

const isolated =
  Boolean(process.env.RADAR_DISPOSABLE_DB?.startsWith("/tmp/radar-db-")) &&
  process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB;
async function run(body: string) {
  if (!isolated) throw new Error("committee tests require the disposable database runner");
  const p = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", `begin; ${body}; rollback;`], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  const vals = out
    .split("\n")
    .filter(
      (l) =>
        l && !/^(BEGIN|ROLLBACK|SET|RESET|INSERT|DELETE|UPDATE)\b/.test(l) && !l.startsWith("{"),
    );
  return { ok: code === 0, out: (out + err).trim(), vals };
}

const A = "c0100000-0000-4000-8000-000000000001"; // admin
const M = "c0100000-0000-4000-8000-000000000002"; // committee manager (viewer role)
const V = "c0100000-0000-4000-8000-000000000003"; // viewer
const E = "c0100000-0000-4000-8000-000000000004"; // editor (not manager)
const ME = "c0100000-0000-4000-8000-000000000005"; // editor + manager, scoped to "data"
const MT = "d0100000-0000-4000-8000-000000000001";
const MB = "d0100000-0000-4000-8000-000000000002";
const AG = "d0100000-0000-4000-8000-000000000003";
const AG2 = "d0100000-0000-4000-8000-000000000004";
const users = [A, M, V, E, ME];
const setup = `insert into auth.users(id, email, aud, role, instance_id) values
  ${users.map((u, i) => `('${u}','u${i}@committee.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000')`).join(",")};
  delete from public.user_roles where user_id in ('${M}','${V}','${E}','${ME}');
  update public.user_roles set role='admin' where user_id='${A}';
  insert into public.user_roles(user_id, role) values ('${M}','viewer'),('${V}','viewer'),('${E}','editor'),('${ME}','editor');
  insert into public.editor_quadrants(user_id, quadrant) values ('${ME}','data');
  insert into public.radar_config(key, value) values ('categories', '[{"id":"tools"},{"id":"data"}]')
    on conflict (key) do update set value = excluded.value;
  insert into public.radar_items(id, data, sort) values
    ('cm-tool','{"name":"Cm Tool","ring":"trial","quadrant":"tools"}',1),
    ('cm-data','{"name":"Cm Data","ring":"assess","quadrant":"data"}',2);
  insert into public.committee_managers(user_id) values ('${M}'),('${ME}');
  insert into public.committee_members(id, full_name, email) values ('${MB}','Member One','one@example.com');
  insert into public.committee_meetings(id, title, meets_at, status) values ('${MT}','Q4 review', now(), 'held');
  insert into public.committee_attendance values ('${MT}','${MB}','present');
  insert into public.committee_agenda_items(id, meeting_id, source_kind, source_ref, item_id, title, decision, from_ring, to_ring, rationale)
    values ('${AG}','${MT}','radar','cm-data','cm-data','Cm Data','move','assess','trial','Proven in two teams'),
           ('${AG2}','${MT}','radar','cm-tool','cm-tool','Cm Tool','move','trial','adopt','Widely used')`;
const as = (id: string) =>
  `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated","aal":"aal2"}', true)`;
const flag = (on: boolean) =>
  `insert into public.feature_flags(key,enabled,audience,reason) values('governance_committee',${on},'everyone','test')
   on conflict(key) do update set enabled=${on}`;
const TABLES = [
  "committee_members",
  "committee_meetings",
  "committee_attendance",
  "committee_agenda_items",
  "committee_actions",
  "committee_settings",
];

describe.skipIf(!isolated)("governance committee", () => {
  test("viewers and editors who are not managers read nothing and cannot call functions", async () => {
    for (const u of [V, E]) {
      const r = await run(
        `${setup}; ${as(u)}; select ${TABLES.map((t) => `(select count(*) from public.${t})`).join("+")};`,
      );
      expect(r.ok).toBe(true);
      expect(r.vals.at(-1)).toBe("0");
      const w = await run(
        `${setup}; ${as(u)}; select public.committee_member_save(null,'X','','x@example.com',true);`,
      );
      expect(w.ok).toBe(false);
      expect(w.out).toContain("not_authorized");
    }
  });

  test("member emails are not readable by viewers or editors", async () => {
    const r = await run(
      `${setup}; ${as(E)}; select count(*) from public.committee_members where email <> '';`,
    );
    expect(r.vals.at(-1)).toBe("0");
  });

  test("committee manager and admin can read and write", async () => {
    for (const u of [M, A]) {
      const r = await run(`${setup}; ${as(u)};
        select public.committee_member_save(null,'New Person','CTO','new@example.com',true) is not null;
        select count(*) from public.committee_members;`);
      expect(r.ok).toBe(true);
      expect(r.vals.at(-1)).toBe("2");
    }
  });

  test("direct table writes are denied even for managers", async () => {
    const r = await run(
      `${setup}; ${as(M)}; insert into public.committee_members(full_name,email) values('X','x@example.com');`,
    );
    expect(r.ok).toBe(false);
  });

  test("only admins grant the committee manager capability; grant is audited", async () => {
    const denied = await run(
      `${setup}; ${as(M)}; select public.committee_manager_set('${V}', true);`,
    );
    expect(denied.ok).toBe(false);
    const ok = await run(`${setup}; ${as(A)}; select public.committee_manager_set('${V}', true);
      reset role; select count(*) from public.admin_activity where action='committee.manager_granted' and target='${V}';
      ${as(V)}; select public.committee_access();`);
    expect(ok.ok).toBe(true);
    expect(ok.vals.slice(-2)).toEqual(["1", "t"]);
  });

  test("finalized meeting is immutable at the database level", async () => {
    const r = await run(`${setup};
      update public.committee_meetings set status='finalized' where id='${MT}';
      update public.committee_agenda_items set rationale='changed' where id='${AG}';`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("meeting_finalized");
    const att =
      await run(`${setup}; update public.committee_meetings set status='finalized' where id='${MT}';
      delete from public.committee_attendance;`);
    expect(att.out).toContain("meeting_finalized");
    const mt =
      await run(`${setup}; update public.committee_meetings set status='finalized' where id='${MT}';
      update public.committee_meetings set title='x';`);
    expect(mt.out).toContain("meeting_finalized");
    const fn =
      await run(`${setup}; update public.committee_meetings set status='finalized' where id='${MT}';
      ${as(M)}; select public.committee_action_save(null,'${MT}','Follow up',null,'Someone',null,'open');`);
    expect(fn.out).toContain("meeting_finalized");
  });

  test("apply-to-radar goes through radar_mutate_item and records the change event", async () => {
    const r = await run(`${setup}; ${as(ME)};
      select public.committee_apply_decision('${AG}', (select revision from public.radar_items where id='cm-data')) is not null;
      reset role;
      select data->>'ring' from public.radar_items where id='cm-data';
      select (a.applied_change_event_id = e.id)::text || ':' || (e.reason like 'Committee: Q4 review%')::text
        from public.committee_agenda_items a join public.radar_change_events e on e.id = a.applied_change_event_id where a.id='${AG}';`);
    expect(r.ok).toBe(true);
    expect(r.vals.slice(-2)).toEqual(["trial", "true:true"]);
  });

  test("apply respects editor quadrant scope and requires edit rights", async () => {
    const scoped = await run(`${setup}; ${as(ME)};
      select public.committee_apply_decision('${AG2}', (select revision from public.radar_items where id='cm-tool'));`);
    expect(scoped.ok).toBe(false);
    expect(scoped.out).toContain("not_authorized");
    const viewer = await run(`${setup}; ${as(M)};
      select public.committee_apply_decision('${AG}', (select revision from public.radar_items where id='cm-data'));`);
    expect(viewer.ok).toBe(false);
    const stale = await run(
      `${setup}; ${as(A)}; select public.committee_apply_decision('${AG}', -1);`,
    );
    expect(stale.out).toContain("stale_revision");
  });

  test("feature off blocks reads, functions and writes but keeps data", async () => {
    const r = await run(`${setup}; ${flag(false)}; ${as(A)};
      select public.committee_member_save(null,'X','','x2@example.com',true);`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("feature_disabled");
    const svc = await run(`${setup}; ${flag(false)}; set local role service_role;
      select set_config('request.jwt.claims','{"role":"service_role"}',true);
      insert into public.committee_members(full_name,email) values('Y','y@example.com');`);
    expect(svc.ok).toBe(false);
    const read =
      await run(`${setup}; ${flag(false)}; ${as(A)}; select count(*) from public.committee_members;
      reset role; select count(*) from public.committee_members;`);
    expect(read.vals.slice(-2)).toEqual(["0", "1"]);
  });

  test("MoM send is rate limited and audited", async () => {
    const r =
      await run(`${setup}; update public.committee_meetings set status='finalized' where id='${MT}'; ${as(M)};
      select count(*) from public.committee_mom_send_begin('${MT}');
      select public.committee_mom_send_finish('${MT}', 1, true, 'ok');
      select count(*) from public.committee_mom_send_begin('${MT}');
      select count(*) from public.committee_mom_send_begin('${MT}');
      select count(*) from public.committee_mom_send_begin('${MT}');`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("rate_limited");
  });

  test("only finalized minutes can be emailed", async () => {
    const r = await run(
      `${setup}; ${as(M)}; select count(*) from public.committee_mom_send_begin('${MT}')`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("meeting_not_finalized");
    const ok =
      await run(`${setup}; update public.committee_meetings set status='finalized' where id='${MT}';
      ${as(M)}; select count(*) from public.committee_mom_send_begin('${MT}')`);
    expect(ok.ok).toBe(true);
    expect(ok.vals.at(-1)).toBe("1");
  });

  test("app call to can_edit_items uses the database's argument names", async () => {
    const r =
      await run(`select array_to_string(proargnames, ',') from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname='${CAN_EDIT_ITEMS_RPC.fn}'`);
    expect(r.vals.at(-1)?.split(",").sort()).toEqual(
      Object.keys(CAN_EDIT_ITEMS_RPC.args(A)).sort(),
    );
    const named = await run(
      `${setup}; ${as(A)}; select public.can_edit_items(_user_id => '${A}'::uuid)`,
    );
    expect(named.vals.at(-1)).toBe("t");
  });

  const aiRows = `insert into public.ai_suggestions(kind, lang, period, content, model, provider_host, prompt_version, created_by) values
    ('monthly_ring_review','en',null,'{"summary":"s","reviews":[{"ref":"cm-tool","name":"Cm Tool","current":"trial","suggested":"adopt","action":"move","reason":"r"},{"ref":"cm-data","name":"Cm Data","action":"keep"}]}','m','h','v','${A}'),
    ('monthly_candidates','en',null,'{"summary":"s","candidates":[{"name":"New Thing","quadrant":"tools","ring":"assess"}]}','m','h','v','${A}');
    insert into public.technology_requests(user_id, kind, payload, status) values ('${V}','add','{"name":"Req Tech"}','pending')`;
  const featureFlag = (key: string, on: boolean) =>
    `insert into public.feature_flags(key,enabled,audience,reason) values('${key}',${on},'everyone','test')
     on conflict(key) do update set enabled=${on}`;

  test("agenda sources include AI ring-move suggestions and link them to the radar item", async () => {
    const r =
      await run(`${setup}; ${aiRows}; ${featureFlag("requests", true)}; ${featureFlag("ai", true)}; ${featureFlag("ai_monthly_review", true)};
      ${as(M)};
      select (public.committee_agenda_sources()->>'aiEnabled');
      select jsonb_path_query_array(public.committee_agenda_sources()->'ai', '$[*].kind') @> '["monthly_ring_review","monthly_candidates"]';
      select (select jsonb_array_length(s->'entries') from jsonb_array_elements(public.committee_agenda_sources()->'ai') s where s->>'kind'='monthly_ring_review');
      select public.committee_agenda_add('${MT}', 'ai',
        (select s->>'id' from jsonb_array_elements(public.committee_agenda_sources()->'ai') s where s->>'kind'='monthly_ring_review'), 0, null) is not null;
      select item_id from public.committee_agenda_items where source_kind='ai'`);
    expect(r.out).not.toContain("ERROR");
    expect(r.vals.slice(-5)).toEqual(["true", "t", "1", "t", "cm-tool"]);
  });

  test("requests and AI drafts are hidden from agenda sources when their switches are off", async () => {
    const r =
      await run(`${setup}; ${aiRows}; ${featureFlag("requests", false)}; ${featureFlag("ai_monthly_review", false)};
      ${as(M)};
      select public.committee_agenda_sources()->>'requestsEnabled', public.committee_agenda_sources()->>'aiEnabled',
        jsonb_array_length(public.committee_agenda_sources()->'requests'), jsonb_array_length(public.committee_agenda_sources()->'ai')`);
    expect(r.out).not.toContain("ERROR");
    expect(r.vals.at(-1)).toBe("false|false|0|0");
  });

  test("new functions are not executable by anon", async () => {
    const r = await run(`select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname like 'committee_%' and has_function_privilege('anon', p.oid, 'EXECUTE')`);
    expect(r.vals.at(-1)).toBe("0");
  });

  test("action status can change on finalized minutes via the dedicated function only, audited", async () => {
    const AC = "d0100000-0000-4000-8000-000000000009";
    const r = await run(`${setup};
      insert into public.committee_actions(id, meeting_id, description) values ('${AC}','${MT}','Follow up');
      update public.committee_meetings set status='finalized' where id='${MT}';
      ${as(M)};
      select public.committee_action_set_status('${AC}','done');
      reset role;
      select status from public.committee_actions where id='${AC}';
      select count(*) from public.admin_activity where action='committee.action_status' and target='${AC}'`);
    expect(r.out).not.toContain("ERROR");
    expect(r.vals.slice(-2)).toEqual(["done", "1"]);
    const desc = await run(`${setup};
      insert into public.committee_actions(id, meeting_id, description) values ('${AC}','${MT}','Follow up');
      update public.committee_meetings set status='finalized' where id='${MT}';
      ${as(M)};
      select public.committee_action_save('${AC}','${MT}','Changed',null,'',null,'open')`);
    expect(desc.ok).toBe(false);
    expect(desc.out).toContain("meeting_finalized");
    const viewer = await run(`${setup};
      insert into public.committee_actions(id, meeting_id, description) values ('${AC}','${MT}','Follow up');
      ${as(V)}; select public.committee_action_set_status('${AC}','done')`);
    expect(viewer.ok).toBe(false);
  });

  test("reminders notify admins and managers once per threshold and empty draft agenda", async () => {
    const r = await run(`${setup};
      update public.committee_meetings set meets_at = now() - interval '3 months' + interval '10 days' where id='${MT}';
      insert into public.committee_meetings(title, meets_at, status) values ('Soon', now() + interval '2 days', 'draft');
      select public.committee_reminder_run()->>'sent';
      select public.committee_reminder_run()->>'sent';
      select (select count(distinct user_id) from public.notifications where kind='committee' and dedupe_key like 'committee:empty_agenda:%')
        = (select count(*) from (select unnest(public.active_admin_ids()) union select user_id from public.committee_managers) s)
        and exists (select 1 from public.notifications where kind='committee' and user_id='${M}');
      select count(*) from public.notifications where kind='committee' and user_id in ('${V}','${E}')`);
    expect(r.out).not.toContain("ERROR");
    // Suggested-date reminder is suppressed because a draft is already scheduled; empty agenda fires once.
    expect(r.vals.slice(-4)).toEqual(["1", "0", "t", "0"]);
    const s = await run(`${setup};
      update public.committee_meetings set meets_at = now() - interval '3 months' + interval '10 days' where id='${MT}';
      select public.committee_reminder_run()->>'sent';
      select public.committee_reminder_run()->>'sent';
      select count(*) from public.notification_outbox where event_key like 'committee:suggested:%:14'`);
    expect(s.out).not.toContain("ERROR");
    expect(s.vals.slice(-3)).toEqual(["1", "0", "1"]);
  });

  test("technology decision read: finalized only, role holders only, feature gated", async () => {
    const q = `select decision||'|'||to_ring||'|'||applied from public.committee_latest_decision('cm-data')`;
    const held = await run(
      `${setup}; ${as(V)}; select count(*) from public.committee_latest_decision('cm-data')`,
    );
    expect(held.vals.at(-1)).toBe("0");
    const fin = await run(
      `${setup}; update public.committee_meetings set status='finalized' where id='${MT}'; ${as(V)}; ${q}`,
    );
    expect(fin.out).not.toContain("ERROR");
    expect(fin.vals.at(-1)).toBe("move|trial|false");
    const anon =
      await run(`${setup}; update public.committee_meetings set status='finalized' where id='${MT}';
      set local role anon; select count(*) from public.committee_latest_decision('cm-data')`);
    expect(anon.ok).toBe(false);
    const off =
      await run(`${setup}; update public.committee_meetings set status='finalized' where id='${MT}'; ${flag(false)};
      ${as(V)}; select count(*) from public.committee_latest_decision('cm-data')`);
    expect(off.vals.at(-1)).toBe("0");
  });

  test("digest email ledger is service-only", async () => {
    const r = await run(`${setup}; ${as(A)}; select count(*) from public.digest_email_sends`);
    expect(r.ok).toBe(false);
  });
});
