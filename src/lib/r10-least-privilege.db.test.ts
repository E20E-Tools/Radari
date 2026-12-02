// R10 least-privilege grants (rehearsal). Runs only in the disposable local Postgres runner.
import { describe, expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

const isolated =
  isDisposableDatabase(process.env) && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB;
async function q(sql: string) {
  if (!isolated) throw new Error("R10 tests require the disposable database runner");
  const p = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", sql], {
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

const tables = `select c.oid, c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r'`;

describe.skipIf(!isolated)("R10 least privilege", () => {
  test("no visitor or signed-in user can truncate any table", async () => {
    const r = await q(`select count(*) from (${tables}) t, unnest(array['anon','authenticated']) g
      where has_table_privilege(g, t.oid, 'TRUNCATE')`);
    expect(r.out).toBe("0");
  });

  test("no privilege remains without an access rule that could use it", async () => {
    const r = await q(`select count(*) from (${tables}) t, unnest(array['anon','authenticated']) g,
      unnest(array['SELECT','INSERT','UPDATE','DELETE']) cmd
      where has_table_privilege(g, t.oid, cmd)
        and not exists (select 1 from pg_policies p where p.schemaname='public' and p.tablename=t.relname
          and p.cmd in (cmd,'ALL') and (p.roles @> array[g]::name[] or p.roles @> array['public']::name[]))`);
    expect(r.out).toBe("0");
  });

  test("visitors can still read the public radar", async () => {
    const r = await q(`select has_table_privilege('anon','public.radar_items_public','SELECT')`);
    expect(r.out).toBe("t");
  });

  test("privileges backed by an access rule are kept", async () => {
    const r = await q(`select has_table_privilege('authenticated','public.saved_views','INSERT'),
      has_table_privilege('authenticated','public.user_roles','SELECT'),
      has_table_privilege('authenticated','public.user_roles','INSERT')`);
    expect(r.out).toBe("t|t|f");
  });
});
