// Approved-domain sign-up rule enforced in the database. Rolled back; skipped without a privileged connection.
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
const limit = `insert into public.radar_config(key,value) values ('settings','{}') on conflict (key) do nothing; insert into public.admin_bootstrap(id,user_id) values (1,'00000000-0000-4000-8000-0000000000ff') on conflict do nothing; update public.radar_config set value = jsonb_set(value,'{allowedDomains}','["company.com"]') where key='settings'`;
const add = (id: string, email: string, confirmed: boolean) =>
  `insert into auth.users(id,email,email_confirmed_at,aud,role) values ('${id}','${email}',${confirmed ? "now()" : "null"},'authenticated','authenticated')`;
const roleOf = (id: string) =>
  `select coalesce((select role::text from public.user_roles where user_id='${id}'),'none')`;
const lastValue = (out: string) =>
  out
    .trim()
    .split(/\r?\n/)
    .filter((l) => l !== "ROLLBACK")
    .pop();
const A = "aaaaaaaa-aaaa-4aaa-8aaa-0000000000a1";

describe.skipIf(!hasDb)("sign-up domain rule", () => {
  test("unapproved domain gets no role", async () => {
    const r = await run(`${limit}; ${add(A, "x@evil.io", true)}; ${roleOf(A)}`);
    expect(lastValue(r.out)).toBe("none");
  });
  test("approved domain gets viewer", async () => {
    const r = await run(`${limit}; ${add(A, "y@company.com", true)}; ${roleOf(A)}`);
    expect(lastValue(r.out)).toBe("viewer");
  });
  test("unconfirmed approved-domain email waits for confirmation", async () => {
    const r = await run(`${limit}; ${add(A, "z@company.com", false)}; ${roleOf(A)}`);
    expect(lastValue(r.out)).toBe("none");
  });
});
