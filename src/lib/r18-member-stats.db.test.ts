// R18 member activity aggregation (rehearsal). Runs only in disposable local Postgres.
import { describe, expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

const isolated =
  isDisposableDatabase(process.env) && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB;
async function run(body: string) {
  if (!isolated) throw new Error("R18 tests require the disposable database runner");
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

const A = "a1800000-0000-4000-8000-000000000001";
const M = "a1800000-0000-4000-8000-000000000002";
const NV = "a1800000-0000-4000-8000-000000000003";
const users = `insert into auth.users(id, email, aud, role, instance_id) values
  ('${A}', 'a@r18.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('${M}', 'm@r18.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('${NV}', 'v@r18.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
  update public.user_roles set role='admin' where user_id='${A}';
  update public.user_roles set role='editor' where user_id='${M}';
  update public.user_roles set role='viewer' where user_id='${NV}'`;
const as = (id: string) =>
  `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated","aal":"aal2"}', true)`;
const activity = `insert into public.admin_activity(user_id, action, target, details, source, outcome, trusted) values
  ('${M}', 'sign_in', '', '', 'database', 'success', true),
  ('${M}', 'sign_in', '', '', 'database', 'success', true),
  ('${M}', 'radar_items.update', 'x', '', 'server', 'success', true),
  ('${M}', 'role_grant', 'y', '', 'server', 'success', true),
  ('${NV}', 'radar_items.update', 'z', '', 'server', 'success', true);
  insert into public.assistant_logs(user_id, question) values ('${M}', 'q1'), ('${M}', 'q2'), ('${M}', 'q3')`;

describe.skipIf(!isolated)("R18 member activity stats", () => {
  test("active admin gets per-user aggregated counts in one call", async () => {
    const r = await run(`${users}; ${activity}; ${as(A)};
      select user_id, sign_ins, edits, questions from public.member_activity_stats(array['${M}','${NV}']::uuid[]) order by user_id;`);
    expect(r.ok).toBe(true);
    // M: 2 sign-ins, 1 edit (role_grant excluded), 3 questions. NV: 0 sign-ins, 1 edit, 0 questions.
    expect(r.out).toContain(`${M}|2|1|3`);
    expect(r.out).toContain(`${NV}|0|1|0`);
  });

  test("last_activity is the latest of activity and questions", async () => {
    const r = await run(`${users}; ${activity}; ${as(A)};
      select last_activity is not null from public.member_activity_stats(array['${M}']::uuid[]);`);
    expect(r.ok).toBe(true);
    expect(r.out).toContain("t");
  });

  test("users without any activity still appear with zeros", async () => {
    const r = await run(`${users}; ${as(A)};
      select sign_ins, edits, questions, last_activity is null from public.member_activity_stats(array['${A}']::uuid[]);`);
    expect(r.ok).toBe(true);
    expect(r.out).toContain("0|0|0|t");
  });

  test("non-admin callers get no rows", async () => {
    const r = await run(`${users}; ${activity}; ${as(M)};
      select count(*) from public.member_activity_stats(array['${M}']::uuid[]);`);
    expect(r.ok).toBe(true);
    expect(r.out).toContain("0");
  });

  test("anonymous callers are denied execute", async () => {
    const r = await run(`${users}; ${activity};
      set local role anon; select count(*) from public.member_activity_stats(array['${M}']::uuid[]);`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("permission denied for function member_activity_stats");
  });
});
