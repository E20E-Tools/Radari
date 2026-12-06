import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);

// Architecture snapshots (drizzle/migrations/0167_architecture_snapshots.sql, applied 2026-12-03) rehearsed on the
// current schema, inside a rolled-back transaction. Nothing is applied anywhere else.
// Run alone: bun run test:db:current src/lib/architecture-snapshots.db.test.ts
const staged = readFileSync(
  new URL("../../drizzle/migrations/0167_architecture_snapshots.sql", import.meta.url),
  "utf8",
);

const A = "c4000000-0000-4000-8000-000000000001"; // admin
const E = "c4000000-0000-4000-8000-000000000002"; // editor

const SQL = String.raw`
BEGIN;
SET LOCAL client_min_messages = warning;
INSERT INTO auth.users(id, email) VALUES
  ('${A}','arch-admin@example.invalid'), ('${E}','arch-editor@example.invalid')
  ON CONFLICT (id) DO NOTHING;
INSERT INTO public.user_roles(user_id, role) VALUES ('${A}','admin'), ('${E}','editor')
  ON CONFLICT (user_id) DO UPDATE SET role = excluded.role;
${staged}
CREATE FUNCTION pg_temp.as_user(_u text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub',_u,'role','authenticated','aal','aal2')::text, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; RETURN 'ok'; EXCEPTION WHEN others THEN RETURN SQLSTATE || ' ' || SQLERRM; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated, anon, service_role;

SET LOCAL ROLE service_role;
SELECT 'catalog-tables:' || (jsonb_array_length(public.architecture_catalog()->'tables') > 100);
SELECT 'catalog-fks:' || (jsonb_array_length(public.architecture_catalog()->'foreign_keys') >= 59);
SELECT 'catalog-has-auth:' || (public.architecture_catalog()->'tables' @> '[{"schema":"auth","name":"users"}]');
SELECT 'catalog-fk-shape:' || (public.architecture_catalog()->'foreign_keys' @>
  '[{"from":"public.user_roles","columns":["user_id"],"to":"auth.users","on_delete":"cascade"}]');
SELECT 'catalog-no-rows:' || (public.architecture_catalog()::text NOT LIKE '%arch-admin@example.invalid%');
INSERT INTO public.architecture_snapshots(source, deployment_id, data)
  SELECT 'manual', 'dpl-' || g, '{"version":1}'::jsonb FROM generate_series(1, 30) g;
SELECT 'kept:' || count(*) FROM public.architecture_snapshots;
-- Later than the 30 rows above: all share now(), and the keep-24 trim breaks ties by random id,
-- so without this the first run was sometimes trimmed at once and the duplicate went in.
INSERT INTO public.architecture_snapshots(source, deployment_id, data, created_at)
  VALUES ('first_run', 'dpl-x', '{}', now() + interval '1 second');
SELECT 'dup-first-run:' || pg_temp.err($q$INSERT INTO public.architecture_snapshots(source, deployment_id, data) VALUES ('first_run', 'dpl-x', '{}')$q$);
SELECT 'bad-source:' || pg_temp.err($q$INSERT INTO public.architecture_snapshots(source, deployment_id, data) VALUES ('hourly', 'dpl-y', '{}')$q$);
SELECT 'not-object:' || pg_temp.err($q$INSERT INTO public.architecture_snapshots(source, deployment_id, data) VALUES ('manual', 'dpl-y', '[]')$q$);
RESET ROLE;

SET LOCAL ROLE anon;
SELECT 'anon-catalog:' || pg_temp.err('SELECT public.architecture_catalog()');
SELECT 'anon-read:' || pg_temp.err('SELECT 1 FROM public.architecture_snapshots');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('${E}');
SELECT 'editor-catalog:' || pg_temp.err('SELECT public.architecture_catalog()');
SELECT 'editor-rows:' || count(*) FROM public.architecture_snapshots;
SELECT 'editor-insert:' || pg_temp.err($q$INSERT INTO public.architecture_snapshots(source, deployment_id, data) VALUES ('manual', 'e', '{}')$q$);
SELECT pg_temp.as_user('${A}');
SELECT 'admin-rows:' || count(*) FROM public.architecture_snapshots;
SELECT 'admin-insert:' || pg_temp.err($q$INSERT INTO public.architecture_snapshots(source, deployment_id, data) VALUES ('manual', 'a', '{}')$q$);
SELECT 'admin-delete:' || pg_temp.err('DELETE FROM public.architecture_snapshots');
SELECT 'admin-catalog:' || pg_temp.err('SELECT public.architecture_catalog()');
RESET ROLE;
ROLLBACK;`;

describe.skipIf(!isolated)("architecture snapshots (0167)", () => {
  test("service-role catalog, admin-only reads, newest 24 kept, one first run per deployment", async () => {
    const p = Bun.spawn(["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1"], {
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
    p.stdin.write(SQL);
    p.stdin.end();
    const [out, err, code] = await Promise.all([
      new Response(p.stdout).text(),
      new Response(p.stderr).text(),
      p.exited,
    ]);
    expect(err).toBe("");
    expect(code).toBe(0);
    const lines = out.split(/\r?\n/); // psql on Windows ends lines with \r\n
    for (const want of [
      "catalog-tables:true",
      "catalog-fks:true",
      "catalog-has-auth:true",
      "catalog-fk-shape:true",
      "catalog-no-rows:true",
      "kept:24",
      "editor-rows:0",
      "admin-rows:24",
    ])
      expect(lines).toContain(want);
    expect(out).toMatch(/dup-first-run:23505 /);
    expect(out).toMatch(/bad-source:23514 /);
    expect(out).toMatch(/not-object:23514 /);
    expect(out).toMatch(/anon-catalog:42501 permission denied for function architecture_catalog/);
    expect(out).toMatch(/anon-read:42501 permission denied for table architecture_snapshots/);
    expect(out).toMatch(/editor-catalog:42501 /);
    expect(out).toMatch(/editor-insert:42501 /);
    expect(out).toMatch(/admin-insert:42501 /);
    expect(out).toMatch(/admin-delete:42501 /);
    expect(out).toMatch(/admin-catalog:42501 /);
  });
});
