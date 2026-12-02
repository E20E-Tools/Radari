import { beforeAll, expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";
if (!isDisposableDatabase(process.env)) throw new Error("disposable_database_required");

async function sql(body: string) {
  const process = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-qAt", "-c", body], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(process.stdout).text(),
    new Response(process.stderr).text(),
    process.exited,
  ]);
  if (code) throw new Error(err);
  return out.trim().split(/\r?\n/).at(-1);
}
beforeAll(async () => {
  await sql(await Bun.file("drizzle/migrations/0091_home_builder_and_about.sql").text());
  const staged = Bun.file("supabase/pending/login_style_public.sql");
  await sql(
    await (
      (await staged.exists()) ? staged : Bun.file("drizzle/migrations/0106_login_style_public.sql")
    ).text(),
  );
});
for (const style of ["radar", "split", "glass", "minimal", "blueprint", "orbit"]) {
  test(`public projection accepts ${style} and hides private config`, async () => {
    expect(
      await sql(
        `BEGIN; INSERT INTO public.radar_config(key,value) VALUES('settings','{"loginStyle":"${style}","ssoDomain":"private.invalid","requireAdminMfa":true}') ON CONFLICT(key) DO UPDATE SET value=excluded.value; SET LOCAL ROLE anon; SELECT value->>'loginStyle'='${style}' AND NOT(value ?| ARRAY['ssoDomain','requireAdminMfa']) FROM public.radar_config_public() WHERE key='settings'; ROLLBACK;`,
      ),
    ).toBe("t");
  });
}
for (const value of ['"invalid"', "null", "3", "{}", '["radar"]']) {
  test(`public projection hides invalid loginStyle ${value}`, async () => {
    expect(
      await sql(
        `BEGIN; INSERT INTO public.radar_config(key,value) VALUES('settings','{"loginStyle":${value}}') ON CONFLICT(key) DO UPDATE SET value=excluded.value; SET LOCAL ROLE anon; SELECT NOT(value ? 'loginStyle') FROM public.radar_config_public() WHERE key='settings'; ROLLBACK;`,
      ),
    ).toBe("t");
  });
}
test("projection rehearsal preserves rows, grants and policies", async () => {
  const evidence = `SELECT md5((SELECT coalesce(string_agg(key||value::text||updated_at::text,'' ORDER BY key),'') FROM public.radar_config)||(SELECT proacl::text FROM pg_proc WHERE oid='public.radar_config_public()'::regprocedure)||(SELECT coalesce(string_agg(policyname||qual||coalesce(with_check,''),'' ORDER BY policyname),'') FROM pg_policies WHERE tablename='radar_config'))`;
  const before = await sql(evidence);
  const staged = Bun.file("supabase/pending/login_style_public.sql");
  await sql(
    await (
      (await staged.exists()) ? staged : Bun.file("drizzle/migrations/0106_login_style_public.sql")
    ).text(),
  );
  expect(await sql(evidence)).toBe(before);
});
