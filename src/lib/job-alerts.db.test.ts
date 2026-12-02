import { describe, expect, test } from "bun:test";

// 0143: in-app alerts for failed jobs and a late weekly trends report; previous report kept.
const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);
const ADMIN = "e9100000-0000-4000-8000-000000000001";
const VIEWER = "e9100000-0000-4000-8000-000000000002";
const seed = `insert into auth.users(id,email,aud,role,instance_id) values
 ('${ADMIN}','alerts-admin@fixture.invalid','authenticated','authenticated','00000000-0000-0000-0000-000000000000'),
 ('${VIEWER}','alerts-viewer@fixture.invalid','authenticated','authenticated','00000000-0000-0000-0000-000000000000');
delete from public.user_roles where user_id in ('${ADMIN}','${VIEWER}');
insert into public.user_roles(user_id,role) values ('${ADMIN}','admin'),('${VIEWER}','viewer');
insert into public.feature_flags(key,enabled,audience) values('ai',true,'everyone'),('trends',true,'everyone'),('ai_trends',true,'everyone') on conflict(key) do update set enabled=true,audience='everyone';
insert into public.ai_trends_state(id) values(1) on conflict(id) do nothing;`;
const count = (who: string, like: string) =>
  `select count(*) from public.notifications where user_id='${who}' and kind='ops_alert' and dedupe_key like '${like}'`;

async function run(sql: string) {
  const p = Bun.spawn(["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1"], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  p.stdin.write(`begin;${seed}${sql};rollback;`);
  p.stdin.end();
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { ok: code === 0, out: out.trim().split(/\r?\n/), err };
}

describe.skipIf(!isolated)("job alerts and previous trends report", () => {
  test("failed job alerts admins once a day, never viewers", async () => {
    const r = await run(`select public.ops_job_failed('weekly-digest','Error: boom');
select public.ops_job_failed('weekly-digest','Error: again');
${count(ADMIN, "ops:job-failed:weekly-digest:%")};
${count(VIEWER, "ops:job-failed:%")}`);
    expect(r.err).toBe("");
    expect(r.out.slice(-2)).toEqual(["1", "0"]);
  });

  test("bad job id is refused; clients cannot call the alert functions", async () => {
    expect((await run(`select public.ops_job_failed('Bad Id!','x')`)).ok).toBe(false);
    const asUser = `set local role authenticated;select set_config('request.jwt.claims','{"sub":"${ADMIN}","role":"authenticated"}',true);`;
    expect((await run(`${asUser}select public.ops_job_failed('weekly-digest','x')`)).ok).toBe(
      false,
    );
    expect((await run(`${asUser}select public.ops_trends_late_check()`)).ok).toBe(false);
  });

  test("late weekly report alerts once per week; off or fresh does not", async () => {
    const r =
      await run(`update public.ai_trends_state set weekly_enabled=false, updated_at=now()-interval '20 days' where id=1;
select public.ops_trends_late_check();
update public.ai_trends_state set weekly_enabled=true, updated_at=now()-interval '2 days' where id=1;
select public.ops_trends_late_check();
update public.ai_trends_state set updated_at=now()-interval '9 days' where id=1;
select public.ops_trends_late_check();
select public.ops_trends_late_check();
${count(ADMIN, "ops:trends-late:%")}`);
    expect(r.err).toBe("");
    expect(r.out.slice(-5)).toEqual(["f", "f", "t", "t", "1"]);
  });

  test("a new report keeps the previous suggested rings", async () => {
    const week = "date_trunc('week',now() at time zone 'UTC')::date";
    const report = (ring: string) =>
      `'{"summary":"s","technologies":[{"ref":"k8s","suggestedRing":"${ring}"}]}'::jsonb`;
    const finish = (ring: string, key: string) =>
      `update public.ai_trends_state set lease_token=null,lease_until=null,paused=null,updated_at=null where id=1;
select public.ai_trends_finish((public.ai_trends_claim('${key}',false,${week})->>'token')::uuid, ${report(ring)}, 'm', 'h', null);`;
    const r = await run(`${finish("trial", "trends-alerts-one")}
${finish("adopt", "trends-alerts-two")}
set local role authenticated;select set_config('request.jwt.claims','{"sub":"${VIEWER}","role":"authenticated"}',true);
select public.ai_trends_read()->'previous'->'rings'->>'k8s', public.ai_trends_read()->'report'->'technologies'->0->>'suggestedRing'`);
    expect(r.err).toBe("");
    expect(r.out.at(-1)).toBe("trial|adopt");
  });

  test("switch off: job_alerts sends nothing; review_cover stops redirecting reviews", async () => {
    const off = (k: string) =>
      `insert into public.feature_flags(key,enabled,audience) values('${k}',false,'everyone') on conflict(key) do update set enabled=false;`;
    const B = "e9100000-0000-4000-8000-000000000003";
    const r = await run(`${off("job_alerts")}
select public.ops_job_failed('weekly-digest','Error: boom');
update public.ai_trends_state set weekly_enabled=true, updated_at=null where id=1;
select public.ops_trends_late_check();
${count(ADMIN, "ops:%")};
insert into auth.users(id,email,aud,role,instance_id) values ('${B}','alerts-backup@fixture.invalid','authenticated','authenticated','00000000-0000-0000-0000-000000000000');
delete from public.user_roles where user_id='${B}'; insert into public.user_roles(user_id,role) values ('${B}','admin');
insert into public.request_review_cover(admin_id,backup_id,starts_on,ends_on,note) values ('${ADMIN}','${B}',current_date,current_date+3,'');
select coalesce(public.review_cover_for('${ADMIN}')::text,'none');
${off("review_cover")}
select coalesce(public.review_cover_for('${ADMIN}')::text,'none');
select count(*) from public.request_review_cover where admin_id='${ADMIN}'`);
    expect(r.err).toBe("");
    expect(r.out.slice(-5)).toEqual(["f", "0", B, "none", "1"]);
  });
});
