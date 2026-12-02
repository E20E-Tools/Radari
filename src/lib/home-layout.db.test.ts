import { expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";
import { defaultHomeLayout } from "./home-layout";
if (!isDisposableDatabase(process.env)) throw new Error("disposable_database_required");
const user = "d1560000-0000-4000-8000-000000000001";
const setup = `INSERT INTO auth.users(id,email) VALUES('${user}','home-layout@local.invalid'); UPDATE public.user_roles SET role='admin' WHERE user_id='${user}';`;
const auth = `SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','{"sub":"${user}","role":"authenticated","aal":"aal2"}',true);`;
const layout = `'${JSON.stringify(defaultHomeLayout()).replaceAll("'", "''")}'::jsonb`;
// SQL goes in on stdin: Windows passes command-line arguments in its ANSI code page (Arabic and
// em dashes arrive broken) and caps their length at 32K characters (2 Dec 2026).
async function run(body: string) {
  const p = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-qAt", "-f", "-"], {
    stdin: new Blob([`BEGIN; ${body}; ROLLBACK;`]),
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
test("SQL default and shared TypeScript default agree", async () => {
  expect(JSON.parse((await run("SELECT public.home_layout_default()")) ?? "null")).toEqual(
    defaultHomeLayout(),
  );
});
test("SQL validates every default block and rejects HTML, CSS, colour, font and oversized text", async () => {
  expect(
    await run(
      `SELECT public.home_layout_valid(${layout}) AND NOT public.home_layout_valid(jsonb_set(${layout},'{screens,entry,blocks,0,props,text}','"<script>"')) AND NOT public.home_layout_valid(jsonb_set(${layout},'{screens,entry,blocks,0,style}','{"position":"fixed"}')) AND NOT public.home_layout_valid(jsonb_set(${layout},'{screens,entry,blocks,0,props,text}',to_jsonb(repeat('a',4001)))) AND NOT public.home_layout_valid(jsonb_set(${layout},'{screens,entry,blocks,0,style,font}','"evil"')) AND NOT public.home_layout_valid(jsonb_set(${layout},'{screens,entry,blocks,0,style,color}','{"mode":"custom","light":"red","dark":"#ffffff"}'))`,
    ),
  ).toBe("t");
});
test("save draft never appears in public projection", async () => {
  expect(
    await run(
      `${setup} ${auth} SELECT public.home_layout_save(${layout},NULL,'draft'); RESET ROLE; SET LOCAL ROLE anon; SELECT count(*)=0 FROM public.radar_config_public() WHERE key='homeLayout'`,
    ),
  ).toBe("t");
});
test("published projection has no draft/history metadata", async () => {
  expect(
    await run(
      `${setup} ${auth} SELECT public.home_layout_save(${layout},NULL,'publish'); RESET ROLE; SET LOCAL ROLE anon; SELECT value->>'schema'='1' AND NOT (value ? 'draft' OR value ? 'history' OR value ? 'actor') FROM public.radar_config_public() WHERE key='homeLayout'`,
    ),
  ).toBe("t");
});
for (const role of ["editor", "viewer"])
  test(`${role} cannot read drafts, write RPC or bypass using direct writes`, async () => {
    expect(
      await run(
        `${setup} ${auth} SELECT public.home_layout_save(${layout},NULL,'draft'); RESET ROLE; INSERT INTO auth.users(id,email) VALUES('d1560000-0000-4000-8000-000000000099','second-admin@local.invalid'); UPDATE public.user_roles SET role='admin' WHERE user_id='d1560000-0000-4000-8000-000000000099'; UPDATE public.user_roles SET role='${role}' WHERE user_id='${user}'; ${auth} DO $$ BEGIN PERFORM public.home_layout_read(); RAISE EXCEPTION 'unexpected'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$; DO $$ BEGIN PERFORM public.home_layout_save(${layout},NULL,'publish'); RAISE EXCEPTION 'unexpected'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$; SELECT count(*)=0 FROM public.radar_config WHERE key='homeLayout'`,
      ),
    ).toBe("t");
  });
test("admin direct write bypass is blocked", async () => {
  expect(
    await run(
      `${setup} ${auth} DO $$ BEGIN INSERT INTO public.radar_config(key,value) VALUES('homeLayout','{}'); RAISE EXCEPTION 'unexpected'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$; SELECT true`,
    ),
  ).toBe("t");
});
test("CAS rejects stale concurrent publication", async () => {
  expect(
    await run(
      `${setup} ${auth} SELECT public.home_layout_save(${layout},NULL,'draft'); DO $$ BEGIN PERFORM public.home_layout_save(${layout},NULL,'publish'); RAISE EXCEPTION 'unexpected'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'home_layout_conflict' THEN RAISE; END IF; END $$; SELECT true`,
    ),
  ).toBe("t");
});
test("history capped at last 20 publications and audited", async () => {
  expect(
    await run(
      `${setup} ${auth} DO $$ DECLARE at timestamptz:=NULL; r jsonb; BEGIN FOR i IN 1..22 LOOP r:=public.home_layout_save(${layout},at,'publish'); at:=(r->>'updated_at')::timestamptz; END LOOP; END $$; RESET ROLE; SELECT jsonb_array_length(value->'history')=20 AND (SELECT count(*)=22 FROM public.admin_activity WHERE action='home_layout.publish') FROM public.radar_config WHERE key='homeLayout'`,
    ),
  ).toBe("t");
});
test("restore uses stored version, reset requires typed confirmation, audit retained", async () => {
  expect(
    await run(
      `${setup} ${auth} DO $$ DECLARE r jsonb; at timestamptz; id text; BEGIN r:=public.home_layout_save(${layout},NULL,'publish'); at:=(r->>'updated_at')::timestamptz; id:=r->'value'->'history'->0->>'id'; r:=public.home_layout_save(${layout},at,'restore',id); at:=(r->>'updated_at')::timestamptz; BEGIN PERFORM public.home_layout_save(${layout},at,'reset',NULL,'wrong'); RAISE EXCEPTION 'unexpected'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'confirmation_required' THEN RAISE; END IF; END; PERFORM public.home_layout_save(${layout},at,'reset',NULL,'RESET'); END $$; RESET ROLE; SELECT value->'published'=public.home_layout_default() AND (SELECT count(*)=3 FROM public.admin_activity WHERE action IN ('home_layout.publish','home_layout.restore','home_layout.reset')) FROM public.radar_config WHERE key='homeLayout'`,
    ),
  ).toBe("t");
});

test("consolidated projection preserves all 0087 fields plus About and published only", async () => {
  const settings = {
    title: "Radar",
    titleAr: "Radar AR",
    logo: "",
    size: 100,
    colorTheme: "emerald",
    fontTheme: "hub",
    footerFirst: "First",
    footerSecond: "Second",
    footerPrefix: "Built by",
    footerFirstUrl: "https://e20e.tools",
    footerSecondUrl: "https://dt.guide",
    navMenu: [],
    guestEntryEnabled: true,
    ssoEnabled: true,
    ssoEnforced: true,
    ssoDomain: "private.invalid",
    radarStyle: "pulse",
    detailStyle: "classic",
    radarIndicators: { change: true, review: true, security: true, licence: true },
    about: { version: "1.2", developers: "Team", updates: "Update", secret: "hidden" },
  };
  const publicSettings = { ...settings };
  delete (publicSettings as Partial<typeof settings>).ssoDomain;
  publicSettings.about = {
    version: "1.2",
    developers: "Team",
    updates: "Update",
  } as typeof settings.about;
  const expected = `'${JSON.stringify(publicSettings)}'::jsonb`;
  expect(
    await run(
      `${setup} INSERT INTO public.radar_config(key,value) VALUES('settings','${JSON.stringify(settings)}') ON CONFLICT(key) DO UPDATE SET value=excluded.value; ${auth} SELECT public.home_layout_save(${layout},NULL,'publish'); RESET ROLE; SET LOCAL ROLE anon; SELECT (SELECT value=${expected} FROM public.radar_config_public() WHERE key='settings') AND (SELECT value=${layout} AND NOT(value ?| ARRAY['draft','history','actorName']) FROM public.radar_config_public() WHERE key='homeLayout')`,
    ),
  ).toBe("t");
});
test("history captures names only from the current actor without email fallback", async () => {
  expect(
    await run(
      `${setup} UPDATE auth.users SET raw_user_meta_data='{"full_name":"Admin Name"}' WHERE id='${user}'; ${auth} SELECT public.home_layout_save(${layout},NULL,'publish'); RESET ROLE; SELECT value->'history'->0->>'actorName'='Admin Name' FROM public.radar_config WHERE key='homeLayout'`,
    ),
  ).toBe("t");
  expect(
    await run(
      `${setup} UPDATE auth.users SET raw_user_meta_data='{"full_name":"private@local.invalid"}' WHERE id='${user}'; ${auth} SELECT public.home_layout_save(${layout},NULL,'publish'); RESET ROLE; SELECT value->'history'->0->'actorName'='null'::jsonb FROM public.radar_config WHERE key='homeLayout'`,
    ),
  ).toBe("t");
});
