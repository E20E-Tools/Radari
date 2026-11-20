import { describe, expect, test } from "bun:test";

const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);

describe.skipIf(!isolated)("staged About public projection", () => {
  test("public text is bounded and private keys stay excluded; rehearsal rolls back", async () => {
    const process = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-At"], {
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
    process.stdin.write(`BEGIN;
      INSERT INTO public.radar_config(key,value) VALUES ('settings',
        '{"title":"Radar","logo":"","ssoDomain":"private.invalid","allowedDomains":["private.invalid"],"requireAdminMfa":true,"about":{"version":"1.2","developers":"Team","updates":"Update","secret":"hidden"}}')
      ON CONFLICT(key) DO UPDATE SET value=excluded.value;
      SET LOCAL ROLE anon;
      SELECT 'valid:' || (value->'about' = '{"version":"1.2","developers":"Team","updates":"Update"}'::jsonb
        AND NOT value ?| ARRAY['ssoDomain','allowedDomains','requireAdminMfa'])::text
      FROM public.radar_config_public() WHERE key='settings';
      RESET ROLE;
      UPDATE public.radar_config SET value=jsonb_set(value,'{about}',jsonb_build_object('version',repeat('x',41),'developers',42,'updates',repeat('x',3001))) WHERE key='settings';
      SET LOCAL ROLE anon;
      SELECT 'invalid:' || (value->'about' = '{}'::jsonb)::text FROM public.radar_config_public() WHERE key='settings';
      ROLLBACK;`);
    process.stdin.end();
    const [out, error, code] = await Promise.all([
      new Response(process.stdout).text(),
      new Response(process.stderr).text(),
      process.exited,
    ]);
    expect(error).toBe("");
    expect(code).toBe(0);
    expect(out).toContain("valid:true");
    expect(out).toContain("invalid:true");
  });
});
