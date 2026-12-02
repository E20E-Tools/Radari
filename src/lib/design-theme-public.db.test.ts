import { beforeAll, expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";
if (!isDisposableDatabase(process.env)) throw new Error("disposable_database_required");
async function sql(body: string) {
  const proc = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-qAt", "-c", body], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code) throw new Error(err);
  return out.trim().split(/\r?\n/).at(-1);
}
beforeAll(async () => {
  await sql(await Bun.file("drizzle/migrations/0091_home_builder_and_about.sql").text());
  await sql(await Bun.file("drizzle/migrations/0103_design_theme_public.sql").text());
  await sql(await Bun.file("drizzle/migrations/0104_site_mode_public.sql").text());
});
test("anonymous visitors receive explicit night mode without private settings", async () => {
  expect(
    await sql(
      `BEGIN; INSERT INTO public.radar_config(key,value) VALUES('settings','{"siteMode":"dark","requireAdminMfa":true,"ssoDomain":"private.invalid"}') ON CONFLICT(key) DO UPDATE SET value=excluded.value; SET LOCAL ROLE anon; SELECT value->>'siteMode'='dark' AND NOT(value ?| ARRAY['requireAdminMfa','ssoDomain']) FROM public.radar_config_public() WHERE key='settings'; ROLLBACK;`,
    ),
  ).toBe("t");
});
test("invalid site mode is omitted from public settings", async () => {
  expect(
    await sql(
      `BEGIN; INSERT INTO public.radar_config(key,value) VALUES('settings','{"siteMode":"invalid"}') ON CONFLICT(key) DO UPDATE SET value=excluded.value; SET LOCAL ROLE anon; SELECT NOT(value ? 'siteMode') FROM public.radar_config_public() WHERE key='settings'; ROLLBACK;`,
    ),
  ).toBe("t");
});
test("anonymous visitors receive saved Mission Control, never private settings", async () => {
  expect(
    await sql(
      `BEGIN; INSERT INTO public.radar_config(key,value) VALUES('settings','{"designTheme":"mission","ssoDomain":"private.invalid","allowedDomains":["private.invalid"]}') ON CONFLICT(key) DO UPDATE SET value=excluded.value; SET LOCAL ROLE anon; SELECT value->>'designTheme'='mission' AND NOT(value ?| ARRAY['ssoDomain','allowedDomains']) FROM public.radar_config_public() WHERE key='settings'; ROLLBACK;`,
    ),
  ).toBe("t");
});
test("invalid design themes are not exposed", async () => {
  expect(
    await sql(
      `BEGIN; INSERT INTO public.radar_config(key,value) VALUES('settings','{"designTheme":"unknown"}') ON CONFLICT(key) DO UPDATE SET value=excluded.value; SET LOCAL ROLE anon; SELECT NOT(value ? 'designTheme') FROM public.radar_config_public() WHERE key='settings'; ROLLBACK;`,
    ),
  ).toBe("t");
});
