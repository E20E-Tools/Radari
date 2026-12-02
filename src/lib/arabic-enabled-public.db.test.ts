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
const SETTINGS = (extra: string) =>
  `INSERT INTO public.radar_config(key,value) VALUES('settings','{"title":"T","ssoDomain":"private.invalid","requireAdminMfa":true${extra}}') ON CONFLICT(key) DO UPDATE SET value=excluded.value;`;
beforeAll(async () => {
  await sql(await Bun.file("drizzle/migrations/0091_home_builder_and_about.sql").text());
  const staged = Bun.file("supabase/pending/arabic_enabled_public.sql");
  const applied = [...new Bun.Glob("drizzle/migrations/*_arabic_enabled_public.sql").scanSync(".")];
  await sql(await ((await staged.exists()) ? staged : Bun.file(applied[0]!)).text());
});
for (const v of [true, false]) {
  test(`visitors see arabicEnabled=${v} and no private settings`, async () => {
    expect(
      await sql(
        `BEGIN; ${SETTINGS(`,"arabicEnabled":${v}`)} SET LOCAL ROLE anon; SELECT (value->'arabicEnabled')='${v}'::jsonb AND NOT(value ?| ARRAY['ssoDomain','requireAdminMfa']) AND value->>'title'='T' FROM public.radar_config_public() WHERE key='settings'; ROLLBACK;`,
      ),
    ).toBe("t");
  });
}
for (const bad of ['"no"', "1", "null", '{"x":1}']) {
  test(`non-boolean arabicEnabled ${bad} is hidden (site treats it as on)`, async () => {
    expect(
      await sql(
        `BEGIN; ${SETTINGS(`,"arabicEnabled":${bad}`)} SET LOCAL ROLE anon; SELECT NOT(value ? 'arabicEnabled') FROM public.radar_config_public() WHERE key='settings'; ROLLBACK;`,
      ),
    ).toBe("t");
  });
}
test("absent switch stays absent", async () => {
  expect(
    await sql(
      `BEGIN; ${SETTINGS("")} SET LOCAL ROLE anon; SELECT NOT(value ? 'arabicEnabled') FROM public.radar_config_public() WHERE key='settings'; ROLLBACK;`,
    ),
  ).toBe("t");
});
