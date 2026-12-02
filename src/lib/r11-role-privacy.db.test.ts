// R11 role privacy (rehearsal). Runs only in the disposable local Postgres runner.
import { describe, expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

const isolated =
  isDisposableDatabase(process.env) && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB;
async function run(body: string) {
  if (!isolated) throw new Error("R11 tests require the disposable database runner");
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

const A = "a1100000-0000-4000-8000-000000000001"; // admin
const E = "a1100000-0000-4000-8000-000000000002"; // editor
const M = "a1100000-0000-4000-8000-000000000003"; // member, no role row
const T = "b1100000-0000-4000-8000-000000000001";
const setup = `insert into auth.users(id, email, aud, role, instance_id) values
  ('${A}','admin@r11.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000'),
  ('${E}','editor@r11.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000'),
  ('${M}','member@r11.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000');
  delete from public.user_roles where user_id in ('${A}','${E}','${M}');
  insert into public.user_roles(user_id, role) values ('${A}','admin'),('${E}','editor');
  insert into public.teams(id,name,owner_user_id) values ('${T}','R11 Team','${E}')`;
const as = (id: string) =>
  `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated","aal":"aal2"}', true)`;
const anon = `set local role anon; select set_config('request.jwt.claims', '{"role":"anon"}', true)`;

const probes = (target: string) => `select concat_ws(',',
  public.has_role('${target}','admin'), public.has_role('${target}','editor'),
  public.is_active_admin('${target}'), public.is_role_holder('${target}'),
  public.can_edit_items('${target}'), public.is_not_suspended('${target}'))`;

describe.skipIf(!isolated)("R11 role privacy", () => {
  test("a member asking about other accounts always gets false", async () => {
    for (const target of [A, E]) {
      const r = await run(`${setup}; ${as(M)}; ${probes(target)}`);
      expect(r.ok).toBe(true);
      expect(
        r.out
          .split(/\r?\n/)
          .filter((l) => l !== "ROLLBACK")
          .pop(),
      ).toBe("f,f,f,f,f,f");
    }
  });

  test("an editor cannot learn who the admins are", async () => {
    const r = await run(
      `${setup}; ${as(E)}; select public.is_active_admin('${A}'), public.has_role('${A}','admin')`,
    );
    expect(
      r.out
        .split(/\r?\n/)
        .filter((l) => l !== "ROLLBACK")
        .pop(),
    ).toBe("f|f");
  });

  test("everyone still gets the true answer about themselves", async () => {
    const a = await run(
      `${setup}; ${as(A)}; select public.is_active_admin('${A}'), public.has_role('${A}','admin')`,
    );
    expect(
      a.out
        .split(/\r?\n/)
        .filter((l) => l !== "ROLLBACK")
        .pop(),
    ).toBe("t|t");
    const e = await run(
      `${setup}; ${as(E)}; select public.can_edit_items('${E}'), public.has_role('${E}','editor')`,
    );
    expect(
      e.out
        .split(/\r?\n/)
        .filter((l) => l !== "ROLLBACK")
        .pop(),
    ).toBe("t|t");
    const m = await run(
      `${setup}; ${as(M)}; select public.is_role_holder('${M}'), public.is_not_suspended('${M}')`,
    );
    expect(
      m.out
        .split(/\r?\n/)
        .filter((l) => l !== "ROLLBACK")
        .pop(),
    ).toBe("f|t");
  });

  test("an active admin can still check other accounts", async () => {
    const r = await run(
      `${setup}; ${as(A)}; select public.has_role('${E}','editor'), public.can_edit_items('${E}')`,
    );
    expect(
      r.out
        .split(/\r?\n/)
        .filter((l) => l !== "ROLLBACK")
        .pop(),
    ).toBe("t|t");
  });

  test("internal database sessions are unaffected", async () => {
    const r = await run(
      `${setup}; select public.has_role('${E}','editor'), public.is_active_admin('${A}')`,
    );
    expect(
      r.out
        .split(/\r?\n/)
        .filter((l) => l !== "ROLLBACK")
        .pop(),
    ).toBe("t|t");
  });

  test("visitors cannot probe roles", async () => {
    const r = await run(`${setup}; ${anon}; select public.has_role('${A}','admin')`);
    expect(
      r.ok
        ? r.out
            .split(/\r?\n/)
            .filter((l) => l !== "ROLLBACK")
            .pop()
        : "denied",
    ).toMatch(/^(f|denied)$/);
  });

  test("the guard helper cannot be called directly", async () => {
    const r = await run(`${setup}; ${as(M)}; select public.r11_may_inspect('${A}')`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("permission denied");
  });

  test("team owner is hidden from non-admins; names stay visible", async () => {
    const names = await run(`${setup}; ${as(M)}; select name from public.teams where id='${T}'`);
    expect(names.ok).toBe(true);
    expect(
      names.out
        .split(/\r?\n/)
        .filter((l) => l !== "ROLLBACK")
        .pop(),
    ).toBe("R11 Team");
    const owner = await run(`${setup}; ${as(M)}; select owner_user_id from public.teams`);
    expect(owner.ok).toBe(false);
    expect(owner.out).toContain("permission denied");
    const denied = await run(`${setup}; ${as(E)}; select * from public.team_owners_admin()`);
    expect(denied.ok).toBe(false);
    const admin = await run(
      `${setup}; ${as(A)}; select owner_user_id from public.team_owners_admin() where team_id='${T}'`,
    );
    expect(
      admin.out
        .split(/\r?\n/)
        .filter((l) => l !== "ROLLBACK")
        .pop(),
    ).toBe(E);
  });
});
