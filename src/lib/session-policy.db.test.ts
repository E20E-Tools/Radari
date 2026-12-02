// Server-side MFA/SSO session policy. Rolled back; skipped without a privileged connection.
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
const A = "aaaaaaaa-aaaa-4aaa-8aaa-0000000000b1";
const setup = (role: string, policy: string) =>
  `insert into public.radar_config(key,value) values ('settings','{}') on conflict (key) do nothing; insert into public.admin_bootstrap(id,user_id) values (1,'00000000-0000-4000-8000-0000000000ff') on conflict do nothing; insert into auth.users(id,email,aud,role) values ('${A}','p@t.local','authenticated','authenticated');
   update public.user_roles set role='${role}' where user_id='${A}';
   update public.radar_config set value = value || '${policy}' where key='settings'`;
const as = (claims: string) =>
  `set local role authenticated; select set_config('request.jwt.claims','{"sub":"${A}","role":"authenticated",${claims}}',true)`;
const last = (r: { out: string }) =>
  r.out
    .trim()
    .split(/\r?\n/)
    .filter((l) => l !== "ROLLBACK")
    .pop();

describe.skipIf(!hasDb)("session policy", () => {
  test("admin with aal1 is not admin while MFA is required", async () => {
    const r = await run(
      `${setup("admin", '{"requireAdminMfa":true}')}; ${as('"aal":"aal1"')}; select public.has_role('${A}','admin')`,
    );
    expect(last(r)).toBe("f");
  });
  test("admin with aal2 is admin", async () => {
    const r = await run(
      `${setup("admin", '{"requireAdminMfa":true}')}; ${as('"aal":"aal2"')}; select public.has_role('${A}','admin')`,
    );
    expect(last(r)).toBe("t");
  });
  test("editor password session refused when SSO is enforced", async () => {
    const r = await run(
      `${setup("editor", '{"ssoEnforced":true,"ssoEnabled":true}')}; ${as('"amr":[{"method":"password"}]')}; select public.has_role('${A}','editor')`,
    );
    expect(last(r)).toBe("f");
  });
  test("editor SSO session allowed when SSO is enforced", async () => {
    const r = await run(
      `${setup("editor", '{"ssoEnforced":true,"ssoEnabled":true}')}; ${as('"amr":[{"method":"sso/saml"}]')}; select public.has_role('${A}','editor')`,
    );
    expect(last(r)).toBe("t");
  });
});
