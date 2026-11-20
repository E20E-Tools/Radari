// Requests follow the committee: migration 0098_request_committee_outcome.sql (formerly staged in
// supabase/pending) on a disposable Postgres; every case rolls back.
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";

const pending = new URL("../../supabase/pending/request_committee_outcome.sql", import.meta.url);
const applied = new URL(
  "../../drizzle/migrations/0098_request_committee_outcome.sql",
  import.meta.url,
);
const sql = readFileSync(existsSync(applied) ? applied : pending, "utf8");

const isolated =
  Boolean(process.env.RADAR_DISPOSABLE_DB?.startsWith("/tmp/radar-db-")) &&
  process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB;
async function run(body: string) {
  if (!isolated) throw new Error("requires the disposable database runner");
  const p = Bun.spawn(
    ["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", `begin; ${sql}; ${body}; rollback;`],
    { stdout: "pipe", stderr: "pipe" },
  );
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  if (code !== 0) console.log(err.slice(0, 600));
  const vals = out
    .split("\n")
    .filter(
      (l) =>
        l &&
        !/^(BEGIN|ROLLBACK|SET|RESET|INSERT|DELETE|UPDATE|ALTER|CREATE|COMMENT|REVOKE)\b/.test(l) &&
        !l.startsWith("{"),
    );
  return { ok: code === 0, out: (out + err).trim(), vals };
}

const A = "c0980000-0000-4000-8000-000000000001"; // admin / committee
const O = "c0980000-0000-4000-8000-000000000002"; // requester
const MT = "d0980000-0000-4000-8000-000000000001";
const CH = "d0980000-0000-4000-8000-000000000011";
const MB = "d0980000-0000-4000-8000-000000000012";
const R = (n: number) => `e0980000-0000-4000-8000-00000000000${n}`;
const G = (n: number) => `f0980000-0000-4000-8000-00000000000${n}`;
const setup = `insert into auth.users(id, email, aud, role, instance_id) values
  ('${A}','a@outcome.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000'),
  ('${O}','o@outcome.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000');
  update public.user_roles set role='admin' where user_id='${A}';
  insert into public.user_roles(user_id, role) values ('${A}','admin') on conflict do nothing;
  update public.committee_settings set quorum = 0 where id = 1;
  insert into public.committee_members(id, full_name, email, role) values
    ('${CH}','Chair','a@outcome.local','chair'),('${MB}','Member','m@example.com','member');
  insert into public.technology_requests(id, user_id, kind, payload) values
    ${[1, 2, 3, 4, 5].map((n) => `('${R(n)}','${O}','add','{"name":"Req ${n}","ring":"assess","quadrant":"tools"}')`).join(",")};
  update public.technology_requests set status='withdrawn' where id='${R(5)}';
  insert into public.committee_meetings(id, title, meets_at, status) values ('${MT}','Outcomes', now(), 'draft');
  insert into public.committee_attendance values ('${MT}','${CH}','invited'),('${MT}','${MB}','invited');
  insert into public.radar_config(key, value) values ('categories', '[{"id":"tools"}]')
    on conflict (key) do update set value = excluded.value;
  insert into public.committee_agenda_items(id, meeting_id, sort, source_kind, source_ref, title, proposal, proposal_quadrant, proposal_ring) values
    ${[1, 2, 3, 4, 5].map((n) => `('${G(n)}','${MT}',${n},'request','${R(n)}','Req ${n}','add','tools','assess')`).join(",")}`;
const as = (id: string) =>
  `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated","aal":"aal2"}', true)`;
const decideAll = `${as(A)};
  select public.committee_meeting_advance('${MT}','review');
  select public.committee_meeting_advance('${MT}','held');
  select public.committee_attendance_mark('${MT}','${CH}','present');
  select public.committee_attendance_mark('${MT}','${MB}','present');
  select public.committee_item_decide('${G(1)}','approved','Fits the strategy');
  select public.committee_item_decide('${G(2)}','rejected','Duplicate tool');
  select public.committee_item_decide('${G(3)}','changes_requested','Need licence details');
  select public.committee_item_decide('${G(4)}','deferred','Revisit next quarter');
  select public.committee_item_decide('${G(5)}','approved','Already withdrawn')`;
const states = `reset role; select id::text || '=' || status || '/' || coalesce(committee_outcome,'-')
  from public.technology_requests where id in (${[1, 2, 3, 4, 5].map((n) => `'${R(n)}'`).join(",")}) order by id`;

describe.skipIf(!isolated)("requests follow the committee outcome", () => {
  test("putting a request on an agenda marks it with committee; withdrawn ones stay untouched", async () => {
    const r = await run(`${setup}; ${states}`);
    expect(r.ok).toBe(true);
    expect(r.vals.slice(-5)).toEqual([
      `${R(1)}=pending/pending`,
      `${R(2)}=pending/pending`,
      `${R(3)}=pending/pending`,
      `${R(4)}=pending/pending`,
      `${R(5)}=withdrawn/-`,
    ]);
  });

  test("decisions alone change nothing until the minutes are finalized", async () => {
    const r = await run(`${setup}; ${decideAll}; ${states}`);
    expect(r.ok).toBe(true);
    expect(r.vals.slice(-5).filter((v) => v.endsWith("pending/pending"))).toHaveLength(4);
  });

  test("finalizing maps Approve/Reject/Request changes/Defer onto each request", async () => {
    const r = await run(`${setup}; ${decideAll};
      select public.committee_meeting_advance('${MT}','finalized'); ${states}`);
    expect(r.ok).toBe(true);
    expect(r.vals.slice(-5)).toEqual([
      `${R(1)}=approved/approved`,
      `${R(2)}=rejected/rejected`,
      `${R(3)}=needs_info/changes_requested`,
      `${R(4)}=pending/deferred`,
      `${R(5)}=withdrawn/-`,
    ]);
  });

  test("each outcome is in the timeline, the decision log and one in-app notice for the owner", async () => {
    const r = await run(`${setup}; ${decideAll};
      select public.committee_meeting_advance('${MT}','finalized'); reset role;
      select count(*) from public.technology_requests t, jsonb_array_elements(t.conversation) c
        where t.user_id='${O}' and c->>'source'='committee';
      select string_agg(details->>'outcome', ',' order by details->>'outcome') from public.request_decisions
        where action='committee_outcome' and actor_id='${A}';
      select count(*) from public.notifications where user_id='${O}' and dedupe_key like 'request-committee:%';
      select count(*) from public.notifications where user_id='${O}' and dedupe_key like 'request-committee:%' and email_status <> 'not_requested';
      select message from (select c->>'message' message from public.technology_requests t, jsonb_array_elements(t.conversation) c
        where t.id='${R(2)}' and c->>'source'='committee') x`);
    expect(r.ok).toBe(true);
    expect(r.vals.slice(-5)).toEqual([
      "4",
      "approved,changes_requested,deferred,rejected",
      "4",
      "0",
      "Committee decision: Rejected — Duplicate tool",
    ]);
  });

  test("removing the agenda item before finalizing clears the with-committee mark", async () => {
    const r = await run(`${setup}; reset role;
      delete from public.committee_agenda_items where id='${G(1)}';
      select coalesce(committee_outcome,'-') from public.technology_requests where id='${R(1)}'`);
    expect(r.ok).toBe(true);
    expect(r.vals.at(-1)).toBe("-");
  });

  test("users cannot set the committee outcome or call the trigger functions directly", async () => {
    const w = await run(`${setup}; ${as(O)};
      update public.technology_requests set committee_outcome='approved' where id='${R(1)}';
      reset role; select committee_outcome from public.technology_requests where id='${R(1)}'`);
    expect(w.vals.at(-1) ?? w.out).not.toBe("approved");
    const f = await run(`${setup}; ${as(A)}; select public.request_committee_finalize();`);
    expect(f.ok).toBe(false);
  });
});
