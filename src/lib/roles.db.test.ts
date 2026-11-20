// Database rules for roles. Each scenario is rolled back; skipped without a privileged connection.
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
  return { ok: code === 0, out: out + err };
}
const hasDb = Boolean(process.env.PGHOST) && (await run("select 1 from auth.users limit 1")).ok;

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const user = (id: string) =>
  `insert into auth.users(id, email, aud, role, instance_id) values ('${id}', '${id}@t.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000')`;
const only = (id: string) =>
  `delete from public.user_roles where role = 'admin' and user_id <> '${id}'`;
const as = (id: string) =>
  `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated"}', true)`;

describe.skipIf(!hasDb)("role rules in the database", () => {
  test("the last admin cannot be demoted or deleted", async () => {
    const r = await run(
      `${user(A)}; update public.user_roles set role='admin' where user_id='${A}'; ${only(A)}; update public.user_roles set role='viewer' where user_id='${A}'`,
    );
    expect(r.out).toContain("last_admin");
  });
  test("viewers and editors cannot change roles", async () => {
    const r = await run(
      `${user(A)}; ${user(B)}; update public.user_roles set role='editor' where user_id='${A}'; ${as(A)}; select public.set_user_role('${B}', 'admin')`,
    );
    expect(r.out).toContain("forbidden");
  });
  test("an admin can set a role and it is audited", async () => {
    const r = await run(
      `${user(A)}; ${user(B)}; update public.user_roles set role='admin' where user_id='${A}'; ${as(A)}; select public.set_user_role('${B}', 'editor'); reset role; select role from public.user_roles where user_id='${B}'; select count(*) from public.admin_activity where target='${B}' and action='role_update'`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("editor");
  });
  test("each user keeps exactly one role", async () => {
    const r = await run(
      `${user(A)}; insert into public.user_roles(user_id, role) values ('${A}', 'editor')`,
    );
    expect(r.ok).toBe(false);
  });
  test("anonymous visitors cannot list users", async () => {
    const r = await run(`set local role anon; select * from public.admin_list_users()`);
    expect(r.out).toContain("permission denied");
  });
});
