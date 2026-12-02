import { beforeAll, expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";
if (!isDisposableDatabase(process.env)) throw new Error("disposable_database_required");

/** Rehearses improvement batch 1 (status dates function + RLS/FK performance hygiene) on a throwaway DB. */
async function sql(body: string) {
  const p = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-qAt", "-c", body], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  if (code) throw new Error(err);
  return out.trim().split(/\r?\n/).at(-1);
}
const migration = (suffix: string) => {
  const [file] = [...new Bun.Glob(`drizzle/migrations/*_${suffix}.sql`).scanSync(".")];
  return Bun.file(file ?? `supabase/pending/${suffix}.sql`).text();
};
const BARE = `'(?<!SELECT )auth\\.uid\\(\\)'`;
let before = 0;
beforeAll(async () => {
  await sql(`CREATE TABLE IF NOT EXISTS public.technology_access_state(item_id text PRIMARY KEY, created_on date);
    CREATE TABLE IF NOT EXISTS public.technology_review_receipts(item_id text, completed_on date)`);
  await sql(`CREATE TABLE pol_before AS SELECT tablename, policyname, permissive, roles, cmd, qual, with_check
    FROM pg_policies WHERE schemaname='public'`);
  before = Number(
    await sql(
      `SELECT count(*) FROM pol_before WHERE coalesce(qual,'') ~ ${BARE} OR coalesce(with_check,'') ~ ${BARE}`,
    ),
  );
  await sql(await migration("rls_select_uid_and_fk_indexes"));
  await sql(await migration("radar_item_status_dates"));
});
test("policies calling auth.uid() existed and none remain bare", async () => {
  expect(before).toBeGreaterThan(20);
  expect(
    await sql(
      `SELECT count(*) FROM pg_policies WHERE schemaname='public' AND (coalesce(qual,'') ~ ${BARE} OR coalesce(with_check,'') ~ ${BARE})`,
    ),
  ).toBe("0");
});
test("only the auth.uid() token changed: roles, command, mode and logic are identical", async () => {
  const wrap = (c: string) => `regexp_replace(b.${c}, ${BARE}, '( SELECT auth.uid() AS uid)', 'g')`;
  expect(
    await sql(`SELECT count(*) FROM pol_before b
      FULL JOIN (SELECT * FROM pg_policies WHERE schemaname='public') a ON a.tablename=b.tablename AND a.policyname=b.policyname
      WHERE a.policyname IS NULL OR b.policyname IS NULL OR a.permissive<>b.permissive OR a.roles<>b.roles
        OR a.cmd<>b.cmd OR a.qual IS DISTINCT FROM ${wrap("qual")}
        OR a.with_check IS DISTINCT FROM ${wrap("with_check")}`),
  ).toBe("0");
});
test("every public foreign key on an existing table now has a covering index", async () => {
  expect(
    await sql(`SELECT count(*) FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace
      WHERE c.contype='f' AND n.nspname='public' AND c.conrelid::regclass::text IN
        ('ai_usage','feature_flag_events','item_comments','notifications','team_usage','webhook_deliveries')
      AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid=c.conrelid
        AND (i.indkey::int2[])[0:array_length(c.conkey,1)-1] @> c.conkey)`),
  ).toBe("0");
});
test("status dates: anon may call it, sees dates only, and first review/first seen are derived", async () => {
  await sql(
    `INSERT INTO public.radar_items_public(id,data,sort) VALUES ('t1','{"id":"t1"}',1),('t2','{"id":"t2"}',2)`,
  );
  await sql(`INSERT INTO public.technology_access_state VALUES ('t1','2026-10-30')`);
  await sql(
    `INSERT INTO public.technology_stewardship(item_id,last_reviewed) VALUES ('t2','2026-11-10')`,
  );
  expect(
    await sql(`SELECT has_function_privilege('anon','public.radar_item_status_dates()','EXECUTE')`),
  ).toBe("t");
  expect(
    await sql(
      `SET ROLE anon; SELECT string_agg(item_id||':'||coalesce(first_seen_at::date::text,'-')||':'||coalesce(last_reviewed_at::date::text,'-'),',' ORDER BY item_id) FROM public.radar_item_status_dates()`,
    ),
  ).toBe("t1:2026-10-30:-,t2:-:2026-11-10");
});
