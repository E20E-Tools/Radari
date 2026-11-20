// Governance committee rebuild: roles, quorum, stages, proposals, votes, decisions, discussion,
// links, ordering and follow-ups. Disposable Postgres only; every case rolls back.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// The exact backfill statements of the applied committee migration.
function backfillSql(): string {
  const sql = readFileSync(
    new URL("../../drizzle/migrations/0096_committee_rebuild.sql", import.meta.url),
    "utf8",
  );
  return sql.slice(sql.indexOf("-- Backfill existing decisions"), sql.indexOf("-- 6. Follow-ups"));
}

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

const A = "c0200000-0000-4000-8000-000000000001"; // admin
const M = "c0200000-0000-4000-8000-000000000002"; // committee manager (viewer role)
const V = "c0200000-0000-4000-8000-000000000003"; // viewer, not a manager
const E = "c0200000-0000-4000-8000-000000000004"; // editor, not a manager
const MT = "d0200000-0000-4000-8000-000000000001";
const CH = "d0200000-0000-4000-8000-000000000011"; // chair
const MB = "d0200000-0000-4000-8000-000000000012"; // member
const OB = "d0200000-0000-4000-8000-000000000013"; // observer
const AG = "d0200000-0000-4000-8000-000000000021"; // radar item cm-data (assess)
const AG2 = "d0200000-0000-4000-8000-000000000022"; // new technology
const users = [A, M, V, E];
const setup = `insert into auth.users(id, email, aud, role, instance_id) values
  ${users.map((u, i) => `('${u}','r${i}@committee.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000')`).join(",")};
  delete from public.user_roles where user_id in ('${M}','${V}','${E}');
  update public.user_roles set role='admin' where user_id='${A}';
  insert into public.user_roles(user_id, role) values ('${M}','viewer'),('${V}','viewer'),('${E}','editor');
  insert into public.radar_config(key, value) values ('categories', '[{"id":"tools"},{"id":"data"}]')
    on conflict (key) do update set value = excluded.value;
  insert into public.radar_items(id, data, sort) values
    ('cm-data','{"name":"Cm Data","ring":"assess","quadrant":"data"}',2);
  insert into public.committee_managers(user_id) values ('${M}');
  insert into public.committee_members(id, full_name, email, role) values
    ('${CH}','Chair Person','r1@committee.local','chair'),('${MB}','Member Two','two@example.com','member'),
    ('${OB}','Observer Three','three@example.com','observer');
  insert into public.committee_meetings(id, title, meets_at, status) values ('${MT}','Q1 review', now(), 'draft');
  insert into public.committee_attendance values ('${MT}','${CH}','invited'),('${MT}','${MB}','invited'),('${MT}','${OB}','invited');
  insert into public.committee_agenda_items(id, meeting_id, sort, source_kind, source_ref, item_id, title)
    values ('${AG}','${MT}',0,'radar','cm-data','cm-data','Cm Data'),('${AG2}','${MT}',1,'new',null,null,'New Thing')`;
const as = (id: string) =>
  `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated","aal":"aal2"}', true)`;
// Move the session into "held" with chair + member present.
const inSession = `${as(M)};
  select public.committee_meeting_advance('${MT}','review');
  select public.committee_meeting_advance('${MT}','held');
  select public.committee_attendance_mark('${MT}','${CH}','present');
  select public.committee_attendance_mark('${MT}','${MB}','present');
  select public.committee_attendance_mark('${MT}','${OB}','present')`;

describe.skipIf(!isolated)("governance committee rebuild", () => {
  test("non-managers read no votes/comments and cannot call the new functions", async () => {
    for (const u of [V, E]) {
      const r = await run(
        `${setup}; ${as(u)}; select (select count(*) from public.committee_votes) + (select count(*) from public.committee_comments)`,
      );
      expect(r.vals.at(-1)).toBe("0");
      for (const call of [
        `public.committee_member_upsert(null,'X','','x@example.com',true,'member')`,
        `public.committee_meeting_advance('${MT}','review')`,
        `public.committee_comment_add('${AG}','hi')`,
        `public.committee_item_decide('${AG}','approved','because')`,
      ]) {
        const w = await run(`${setup}; ${as(u)}; select ${call};`);
        expect(w.ok).toBe(false);
        expect(w.out).toContain("not_authorized");
      }
    }
  });

  test("member roles and quorum are validated and audited", async () => {
    const bad = await run(
      `${setup}; ${as(M)}; select public.committee_member_upsert(null,'X','','x@example.com',true,'king');`,
    );
    expect(bad.out).toContain("invalid_role");
    const ok = await run(`${setup}; ${as(M)};
      select public.committee_member_upsert('${OB}','Observer Three','','three@example.com',true,'member') is not null;
      select public.committee_settings_update('semiannual', 2);
      reset role;
      select role from public.committee_members where id='${OB}';
      select cadence || ':' || quorum from public.committee_settings;
      select count(*) from public.admin_activity where action in ('committee.member_saved','committee.settings_saved')`);
    expect(ok.ok).toBe(true);
    expect(ok.vals.slice(-3)).toEqual(["member", "semiannual:2", "2"]);
    const q = await run(
      `${setup}; ${as(M)}; select public.committee_settings_update('quarterly', 99);`,
    );
    expect(q.out).toContain("invalid_quorum");
  });

  test("session create invites active members; stages move only in order", async () => {
    const c = await run(`${setup}; ${as(M)};
      select public.committee_meeting_create('S2', now(), '', '', array['${CH}','${MB}']::uuid[]) is not null;
      select count(*) from public.committee_attendance a join public.committee_meetings m on m.id = a.meeting_id
        where m.title = 'S2' and a.status = 'invited'`);
    expect(c.vals.at(-1)).toBe("2");
    const jump = await run(
      `${setup}; ${as(M)}; select public.committee_meeting_advance('${MT}','held');`,
    );
    expect(jump.out).toContain("invalid_status_change");
    const empty = await run(`${setup}; ${as(M)};
      select public.committee_meeting_advance(public.committee_meeting_create('S3', now(), '', '', null),'review');`);
    expect(empty.out).toContain("agenda_empty");
    const fin = await run(
      `${setup}; ${inSession}; select public.committee_meeting_advance('${MT}','finalized');`,
    );
    expect(fin.out).toContain("undecided_agenda_items");
  });

  test("proposals are validated and lock once decided", async () => {
    const same = await run(
      `${setup}; ${as(M)}; select public.committee_item_propose('${AG}','move',null,'assess','');`,
    );
    expect(same.out).toContain("invalid_ring");
    const addOnRadar = await run(
      `${setup}; ${as(M)}; select public.committee_item_propose('${AG}','add','data','trial','');`,
    );
    expect(addOnRadar.out).toContain("already_on_radar");
    const badQ = await run(
      `${setup}; ${as(M)}; select public.committee_item_propose('${AG2}','add','nowhere','trial','');`,
    );
    expect(badQ.out).toContain("invalid_quadrant");
    const locked = await run(`${setup}; ${as(M)};
      select public.committee_item_propose('${AG}','move',null,'trial','Two teams use it');
      ${inSession.replace(as(M) + ";", "")};
      select public.committee_item_decide('${AG}','approved','Proven');
      select public.committee_item_propose('${AG}','keep',null,null,'');`);
    expect(locked.out).toContain("already_decided");
  });

  test("only present chair/members vote, only during the session", async () => {
    const early = await run(
      `${setup}; ${as(M)}; select public.committee_vote_set('${AG}','${CH}','for');`,
    );
    expect(early.out).toContain("meeting_not_in_session");
    const obs = await run(
      `${setup}; ${inSession}; select public.committee_vote_set('${AG}','${OB}','for');`,
    );
    expect(obs.out).toContain("not_a_voting_member");
    const absent = await run(`${setup}; ${inSession};
      select public.committee_attendance_mark('${MT}','${MB}','absent');
      select public.committee_vote_set('${AG}','${MB}','for');`);
    expect(absent.out).toContain("member_not_present");
  });

  test("decision needs a reason, quorum and a proposal; tally and radar effect are recorded", async () => {
    const noReason = await run(
      `${setup}; ${inSession}; select public.committee_item_decide('${AG}','rejected','');`,
    );
    expect(noReason.out).toContain("rationale_required");
    const quorum = await run(`${setup}; reset role; update public.committee_settings set quorum = 3;
      ${inSession}; select public.committee_item_decide('${AG}','rejected','Not now');`);
    expect(quorum.out).toContain("quorum_not_met");
    const noProposal = await run(
      `${setup}; ${inSession}; select public.committee_item_decide('${AG}','approved','Yes');`,
    );
    expect(noProposal.out).toContain("proposal_required");
    const ok = await run(`${setup}; ${as(M)};
      select public.committee_item_propose('${AG}','move',null,'trial','Two teams use it');
      ${inSession.replace(as(M) + ";", "")};
      select public.committee_vote_set('${AG}','${CH}','for');
      select public.committee_vote_set('${AG}','${MB}','against');
      select public.committee_item_decide('${AG}','approved','Proven in production');
      select public.committee_item_decide('${AG2}','changes_requested','Needs a security review');
      reset role;
      select outcome||'|'||decision||'|'||from_ring||'|'||to_ring||'|'||vote_note from public.committee_agenda_items where id='${AG}';
      select outcome||'|'||decision from public.committee_agenda_items where id='${AG2}';`);
    expect(ok.ok).toBe(true);
    expect(ok.vals.slice(-2)).toEqual([
      "approved|move|assess|trial|For 1 · Against 1 · Abstain 0",
      "changes_requested|defer",
    ]);
  });

  test("approved move applies to the radar through radar_mutate_item, then minutes finalize and lock", async () => {
    const r = await run(`${setup}; ${as(A)};
      select public.committee_item_propose('${AG}','move',null,'trial','Two teams use it');
      select public.committee_meeting_advance('${MT}','review');
      select public.committee_meeting_advance('${MT}','held');
      select public.committee_item_decide('${AG}','approved','Proven in production');
      select public.committee_item_decide('${AG2}','rejected','Out of scope');
      select public.committee_meeting_advance('${MT}','finalized');
      select public.committee_apply_decision('${AG}', (select revision from public.radar_items where id='cm-data')) is not null;
      reset role;
      select data->>'ring' from public.radar_items where id='cm-data';
      select (e.reason like 'Committee: Q1 review%')::text from public.committee_agenda_items a
        join public.radar_change_events e on e.id = a.applied_change_event_id where a.id='${AG}';`);
    expect(r.ok).toBe(true);
    expect(r.vals.slice(-2)).toEqual(["trial", "true"]);
    for (const call of [
      `public.committee_comment_add('${AG}','late note')`,
      `public.committee_agenda_reorder('${MT}', array['${AG2}','${AG}']::uuid[])`,
      `public.committee_item_links_set('${AG2}','[{"title":"Spec","url":"https://example.com"}]'::jsonb)`,
    ]) {
      const locked = await run(`${setup}; ${as(A)};
        select public.committee_meeting_advance('${MT}','review');
        select public.committee_meeting_advance('${MT}','held');
        select public.committee_item_decide('${AG}','rejected','Not now');
        select public.committee_item_decide('${AG2}','rejected','Not now');
        select public.committee_meeting_advance('${MT}','finalized');
        select ${call};`);
      expect(locked.out).toContain("meeting_finalized");
    }
  });

  test("discussion is append-only and links must be https", async () => {
    const c = await run(`${setup}; ${as(A)};
      select public.committee_comment_add('${AG}','Looks good') is not null;
      reset role;
      select author_label from public.committee_comments;
      update public.committee_comments set body='edited';`);
    expect(c.out).toContain("comment_immutable");
    expect(c.vals).toContain("r0");
    const http = await run(`${setup}; ${as(M)};
      select public.committee_item_links_set('${AG}','[{"title":"Spec","url":"http://example.com"}]'::jsonb);`);
    expect(http.out).toContain("invalid_links");
    const ok = await run(`${setup}; ${as(M)};
      select public.committee_item_links_set('${AG}','[{"title":" Spec ","url":"https://example.com/a","x":1}]'::jsonb);
      reset role; select attachments::text from public.committee_agenda_items where id='${AG}';`);
    expect(ok.vals.at(-1)).toBe('[{"url": "https://example.com/a", "title": "Spec"}]');
  });

  test("agenda reorder accepts only this meeting's full list", async () => {
    const bad = await run(
      `${setup}; ${as(M)}; select public.committee_agenda_reorder('${MT}', array['${AG}']::uuid[]);`,
    );
    expect(bad.out).toContain("invalid_order");
    const ok = await run(`${setup}; ${as(M)};
      select public.committee_agenda_reorder('${MT}', array['${AG2}','${AG}']::uuid[]);
      reset role; select string_agg(title, ',' order by sort) from public.committee_agenda_items where meeting_id='${MT}';`);
    expect(ok.vals.at(-1)).toBe("New Thing,Cm Data");
  });

  test("follow-ups link to this meeting's items; in-progress status works after finalizing", async () => {
    const other = await run(`${setup}; ${as(M)};
      select public.committee_action_upsert(null, public.committee_meeting_create('S9', now(), '', '', null), '${AG}', 'Do it', null, 'Ops', null, 'open');`);
    expect(other.out).toContain("invalid_agenda_item");
    const r = await run(`${setup}; ${as(A)};
      select public.committee_action_upsert(null, '${MT}', '${AG}', 'Security review', '${MB}', '', '2026-01-01', 'open') is not null;
      select public.committee_meeting_advance('${MT}','review');
      select public.committee_meeting_advance('${MT}','held');
      select public.committee_item_decide('${AG}','deferred','Later');
      select public.committee_item_decide('${AG2}','deferred','Later');
      select public.committee_meeting_advance('${MT}','finalized');
      select public.committee_action_set_status((select id from public.committee_actions where meeting_id='${MT}'), 'in_progress');
      reset role; select status from public.committee_actions where meeting_id='${MT}';`);
    expect(r.ok).toBe(true);
    expect(r.vals.at(-1)).toBe("in_progress");
  });

  test("legacy decision save keeps outcome and proposal in step", async () => {
    const r = await run(`${setup}; ${as(M)};
      select public.committee_decision_save('${AG}','move',null,'trial','Legacy path','');
      reset role; select outcome||'|'||proposal||'|'||proposal_ring from public.committee_agenda_items where id='${AG}';`);
    expect(r.vals.at(-1)).toBe("approved|move|trial");
  });

  test("agenda items from requests start with the requested proposal", async () => {
    const r = await run(`${setup};
      insert into public.feature_flags(key,enabled,audience,reason) values('requests',true,'everyone','test')
        on conflict(key) do update set enabled=true;
      insert into public.technology_requests(id, user_id, kind, payload, status) values ('e0200000-0000-4000-8000-000000000001','${V}','add','{"name":"Req Tech","quadrant":"tools","ring":"assess"}','pending');
      ${as(M)};
      select public.committee_agenda_add('${MT}','request','e0200000-0000-4000-8000-000000000001',null,null) is not null;
      reset role; select proposal||'|'||proposal_quadrant||'|'||proposal_ring from public.committee_agenda_items where source_kind='request';`);
    expect(r.out).not.toContain("ERROR");
    expect(r.vals.at(-1)).toBe("add|tools|assess");
  });

  test("migration backfill gives existing decisions (finalized minutes too) an outcome and proposal", async () => {
    const sql = backfillSql();
    expect(sql).toContain("UPDATE public.committee_agenda_items");
    const r = await run(`${setup};
      update public.committee_agenda_items set decision='move', from_ring='assess', to_ring='trial', rationale='Old' where id='${AG}';
      update public.committee_agenda_items set decision='defer', rationale='Old' where id='${AG2}';
      update public.committee_meetings set status='finalized' where id='${MT}';
      ${sql}
      select outcome||'|'||proposal||'|'||proposal_ring from public.committee_agenda_items where id='${AG}';
      select outcome||'|'||coalesce(proposal,'-') from public.committee_agenda_items where id='${AG2}';
      select string_agg(tgname || ':' || tgenabled::text, ',') from pg_trigger where tgname = 'committee_agenda_lock';`);
    expect(r.out).not.toContain("ERROR");
    expect(r.vals.slice(-3)).toEqual([
      "approved|move|trial",
      "deferred|-",
      "committee_agenda_lock:O",
    ]);
  });
});
