import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// Staged lifecycle data (drizzle/migrations/0152_lifecycle_data.sql) rehearsed on today's schema inside
// a rolled-back transaction. Run alone: bun run test:db:current src/lib/lifecycle-data.db.test.ts
const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);
const migration = readFileSync(
  new URL("../../drizzle/migrations/0152_lifecycle_data.sql", import.meta.url),
  "utf8",
);
// The current schema snapshot contains this migration. Its switches and settings rows are
// reference data the snapshot does not carry, so re-run only the migration's INSERTs to reach
// the installed-off starting state; on an older snapshot the whole migration is applied.
const installed =
  Bun.spawnSync([
    "psql",
    "-X",
    "-qAt",
    "-c",
    "SELECT to_regclass('public.technology_lifecycle') IS NOT NULL",
  ])
    .stdout.toString()
    .trim() === "t";
const staged = installed
  ? (migration.match(/^INSERT INTO public\.[a-z_]+[^;]*;/gm) ?? []).join("\n")
  : migration;

const ADMIN = "1c000000-0000-4000-8000-000000000001";
const EDITOR = "1c000000-0000-4000-8000-000000000002";
const VIEWER = "1c000000-0000-4000-8000-000000000003";
const OWNER = "1c000000-0000-4000-8000-000000000004";
const CHAIR = "1c000000-0000-4000-8000-000000000005";
const users = [ADMIN, EDITOR, VIEWER, OWNER, CHAIR];

const seed = String.raw`
INSERT INTO auth.users(id,email,aud,role,instance_id) VALUES
${users.map((u, i) => `('${u}','lc-${i}@fixture.invalid','authenticated','authenticated','00000000-0000-0000-0000-000000000000')`).join(",\n")}
ON CONFLICT (id) DO NOTHING;
DELETE FROM public.user_roles WHERE user_id IN (${users.map((u) => `'${u}'`).join(",")});
INSERT INTO public.user_roles(user_id,role) VALUES ('${ADMIN}','admin'),('${EDITOR}','editor'),('${VIEWER}','viewer'),('${OWNER}','viewer'),('${CHAIR}','editor');
INSERT INTO public.radar_items(id,data) VALUES
 ('lc-node','{"name":"Node.js","quadrant":"platforms","ring":"adopt"}'),
 ('lc-redis','{"name":"Redis","quadrant":"platforms","ring":"adopt"}')
ON CONFLICT (id) DO UPDATE SET data=excluded.data;
-- Fixture only: owners are normally assigned through the audited owner path (guard trigger).
SET LOCAL session_replication_role = replica;
INSERT INTO public.technology_stewardship(item_id,owner_user_id) VALUES ('lc-node','${OWNER}')
ON CONFLICT (item_id) DO UPDATE SET owner_user_id=excluded.owner_user_id;
SET LOCAL session_replication_role = origin;
INSERT INTO public.gov_members(user_id,name,role,active) VALUES ('${CHAIR}','Chair','chair',true);
CREATE FUNCTION pg_temp.as_user(_u text) RETURNS void LANGUAGE sql AS $$
 SELECT set_config('role','authenticated',true), set_config('request.jwt.claims',json_build_object('sub',_u,'role','authenticated')::text,true) $$;
CREATE FUNCTION pg_temp.as_service() RETURNS void LANGUAGE sql AS $$
 SELECT set_config('role','service_role',true), set_config('request.jwt.claims','{"role":"service_role"}',true) $$;
CREATE FUNCTION pg_temp.as_owner() RETURNS void LANGUAGE sql AS $$
 SELECT set_config('role','postgres',true), set_config('request.jwt.claims','{}',true) $$;
CREATE FUNCTION pg_temp.try(_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; RETURN 'ok'; EXCEPTION WHEN OTHERS THEN RETURN 'err:' || SQLERRM; END $$;
CREATE FUNCTION pg_temp.on(_k text) RETURNS void LANGUAGE sql AS $$
 UPDATE public.feature_flags SET enabled=true WHERE key=_k $$;`;

async function run(sql: string) {
  const p = Bun.spawn(["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1"], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  p.stdin.write(`BEGIN;\n${staged}\n${seed}\n${sql};\nROLLBACK;`);
  p.stdin.end();
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  const lines = out.split(/\r?\n/).filter(Boolean); // psql on Windows ends lines with \r\n
  const val = (k: string) => lines.find((l) => l.startsWith(`${k}=`))?.slice(k.length + 1);
  return { code, err, lines, val };
}

const releases = (eol: string) =>
  JSON.stringify([
    { name: "22", eolFrom: eol, isEol: false, latest: "22.1.0" },
    { name: "20", eolFrom: "2026-04-30", isEol: true, latest: "20.19.0" },
  ]);

describe.skipIf(!isolated)("lifecycle data (staged)", () => {
  test("switches start off; the job is refused while off; clients cannot run job functions", async () => {
    const r = await run(String.raw`
SELECT 'flags=' || string_agg(key || ':' || enabled, ',' ORDER BY key) FROM public.feature_flags WHERE key IN ('lifecycle_data','ai_release_notes');
SELECT 'claim_off=' || (public.lifecycle_claim(10)->>'code');
SELECT pg_temp.as_user('${ADMIN}');
SELECT 'client_claim=' || pg_temp.try('SELECT public.lifecycle_claim(10)');
SELECT 'client_record=' || pg_temp.try($q$SELECT public.lifecycle_record(gen_random_uuid(),'lc-node','{}')$q$);
SELECT 'client_finish=' || pg_temp.try($q$SELECT public.lifecycle_finish(gen_random_uuid(),'{}')$q$);
SELECT 'client_write=' || pg_temp.try($q$INSERT INTO public.technology_lifecycle(item_id) VALUES ('lc-redis')$q$);
SELECT 'set_off=' || pg_temp.try($q$SELECT public.lifecycle_set_sources('lc-node','nodejs','22',NULL,NULL,NULL)$q$)`);
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    expect(r.val("flags")).toBe("ai_release_notes:false,lifecycle_data:false");
    expect(r.val("claim_off")).toBe("feature_disabled");
    expect(r.val("client_claim")).toContain("permission denied");
    expect(r.val("client_record")).toContain("permission denied");
    expect(r.val("client_finish")).toContain("permission denied");
    expect(r.val("client_write")).toContain("permission denied");
    expect(r.val("set_off")).toContain("feature_disabled");
  });

  test("sources: owner, section editor and admin may set them; viewers may not; values are checked and audited", async () => {
    const r = await run(String.raw`
SELECT pg_temp.on('lifecycle_data');
SELECT pg_temp.as_user('${VIEWER}');
SELECT 'viewer=' || pg_temp.try($q$SELECT public.lifecycle_set_sources('lc-node','nodejs','22',NULL,NULL,NULL)$q$);
SELECT 'viewer_can=' || public.lifecycle_can_edit('lc-node');
SELECT 'viewer_reads=' || count(*) FROM public.technology_lifecycle;
SELECT pg_temp.as_user('${OWNER}');
SELECT 'owner_can=' || public.lifecycle_can_edit('lc-node');
SELECT 'owner=' || pg_temp.try($q$SELECT public.lifecycle_set_sources('lc-node',' NodeJS ','22','npm','node','https://nodejs.org/en/blog/release')$q$);
SELECT 'owner_other=' || pg_temp.try($q$SELECT public.lifecycle_set_sources('lc-redis','redis',NULL,NULL,NULL,NULL)$q$);
SELECT pg_temp.as_user('${EDITOR}');
SELECT 'editor=' || pg_temp.try($q$SELECT public.lifecycle_set_sources('lc-redis','redis','7.4','npm','redis',NULL)$q$);
SELECT 'bad_url=' || pg_temp.try($q$SELECT public.lifecycle_set_sources('lc-redis',NULL,NULL,NULL,NULL,'http://example.com/x')$q$);
SELECT 'bad_eco=' || pg_temp.try($q$SELECT public.lifecycle_set_sources('lc-redis',NULL,NULL,'cocoapods','x',NULL)$q$);
SELECT 'half_pkg=' || pg_temp.try($q$SELECT public.lifecycle_set_sources('lc-redis',NULL,NULL,'npm',NULL,NULL)$q$);
SELECT 'reads=' || count(*) FROM public.technology_lifecycle;
SELECT pg_temp.as_owner();
SELECT 'stored=' || eol_product || '|' || package_ecosystem || ':' || package_name FROM public.technology_lifecycle WHERE item_id='lc-node';
SELECT 'audit=' || count(*) FROM public.admin_activity WHERE action='lifecycle.sources_set' AND target IN ('lc-node','lc-redis')`);
    expect(r.err).toBe("");
    expect(r.val("viewer")).toContain("not_authorized");
    expect(r.val("viewer_can")).toBe("false");
    expect(r.val("owner_can")).toBe("true");
    expect(r.val("owner")).toBe("ok");
    expect(r.val("owner_other")).toContain("not_authorized");
    expect(r.val("editor")).toBe("ok");
    expect(r.val("bad_url")).toContain("check constraint");
    expect(r.val("bad_eco")).toContain("check constraint");
    expect(r.val("half_pkg")).toContain("package_needs_ecosystem_and_name");
    expect(r.val("reads")).toBe("2");
    expect(r.val("viewer_reads")).toBe("0");
    expect(r.val("stored")).toBe("nodejs|npm:node");
    expect(r.val("audit")).toBe("2");
  });

  test("lease: one run at a time, stale tokens are refused, facts are stored", async () => {
    const r = await run(String.raw`
SELECT pg_temp.on('lifecycle_data');
SELECT pg_temp.as_service();
CREATE TEMP TABLE c AS SELECT public.lifecycle_claim(10) AS j;
SELECT 'claimed=' || (j->>'ok') || ':' || jsonb_array_length(j->'items') FROM c;
SELECT 'busy=' || (public.lifecycle_claim(10)->>'code');
SELECT 'stale=' || (public.lifecycle_record(gen_random_uuid(),'lc-node','{}')->>'code');
SELECT 'bad_limit=' || (public.lifecycle_claim(500)->>'code');
SELECT 'rec=' || (public.lifecycle_record((SELECT (j->>'token')::uuid FROM c),'lc-node',
  jsonb_build_object('eol', jsonb_build_object('product','nodejs','label','Node.js','releases','${releases("2027-04-30")}'::jsonb),
    'advisories', jsonb_build_object('count',3,'more',false,'ids','["GHSA-aaaa-bbbb-cccc","bad id!","CVE-2024-1"]'::jsonb),
    'licence', jsonb_build_object('value','MIT','version','22.1.0')))->>'ok');
SELECT 'facts=' || eol_matched || '|' || jsonb_array_length(eol_releases) || '|' || advisory_count || '|' || advisory_ids::text || '|' || licence
  FROM public.technology_lifecycle WHERE item_id='lc-node';
SELECT 'transient=' || (public.lifecycle_record((SELECT (j->>'token')::uuid FROM c),'lc-node','{"eol":{"error":"timeout"}}')->>'ok');
SELECT 'kept=' || eol_matched || '|' || eol_error FROM public.technology_lifecycle WHERE item_id='lc-node';
SELECT 'finish=' || (public.lifecycle_finish((SELECT (j->>'token')::uuid FROM c),'{"checked":1}')->>'ok');
SELECT 'after_finish=' || (public.lifecycle_record((SELECT (j->>'token')::uuid FROM c),'lc-node','{}')->>'code');
SELECT 'not_due=' || jsonb_array_length(public.lifecycle_claim(10)->'items')`);
    expect(r.err).toBe("");
    expect(r.val("claimed")).toBe("true:2");
    expect(r.val("busy")).toBe("busy");
    expect(r.val("stale")).toBe("lease_lost");
    expect(r.val("bad_limit")).toBe("bad_request");
    expect(r.val("rec")).toBe("true");
    expect(r.val("facts")).toBe('nodejs|2|3|["GHSA-aaaa-bbbb-cccc", "CVE-2024-1"]|MIT');
    expect(r.val("transient")).toBe("true");
    expect(r.val("kept")).toBe("nodejs|timeout");
    expect(r.val("finish")).toBe("true");
    expect(r.val("after_finish")).toBe("lease_lost");
    // lc-node was just checked; only lc-redis is still due.
    expect(r.val("not_due")).toBe("1");
  });

  test("licence change is recorded; committee notice follows the committee hold; a new package is never a change", async () => {
    const lic = (v: string) =>
      `SELECT public.lifecycle_record((SELECT (j->>'token')::uuid FROM c),'lc-redis','{"licence":{"value":"${v}"}}')->>'committeeNotice'`;
    const r = await run(String.raw`
SELECT pg_temp.on('lifecycle_data'); SELECT pg_temp.on('governance_committee');
SELECT pg_temp.as_user('${EDITOR}');
SELECT public.lifecycle_set_sources('lc-redis','redis',NULL,'npm','redis',NULL);
SELECT pg_temp.as_service();
CREATE TEMP TABLE c AS SELECT public.lifecycle_claim(10) AS j;
SELECT 'first=' || coalesce((${lic("BSD-3-Clause")}),'none');
SELECT 'held=' || (${lic("SSPL-1.0")});
SELECT pg_temp.as_owner();
SELECT 'flag=' || licence_previous || '>' || licence || ':' || (licence_changed_at IS NOT NULL) FROM public.technology_lifecycle WHERE item_id='lc-redis';
SELECT 'held_notices=' || count(*) FROM public.notifications WHERE dedupe_key LIKE 'lifecycle:licence:%';
UPDATE public.gov_settings SET notices_released=true;
SELECT pg_temp.as_service();
SELECT 'sent=' || (${lic("AGPL-3.0-only")});
SELECT 'same=' || coalesce((${lic("agpl-3.0-only")}),'none');
SELECT pg_temp.as_owner();
SELECT 'chair=' || count(*) FROM public.notifications WHERE user_id='${CHAIR}' AND kind='committee' AND item_id='lc-redis' AND dedupe_key LIKE 'lifecycle:licence:%';
SELECT 'viewer=' || count(*) FROM public.notifications WHERE user_id='${VIEWER}' AND dedupe_key LIKE 'lifecycle:licence:%';
SELECT pg_temp.as_user('${EDITOR}');
SELECT public.lifecycle_set_sources('lc-redis','redis',NULL,'PyPI','redis',NULL);
SELECT pg_temp.as_owner();
SELECT 'reset=' || coalesce(licence,'null') || '|' || coalesce(licence_previous,'null') FROM public.technology_lifecycle WHERE item_id='lc-redis';
SELECT pg_temp.as_service();
SELECT 'new_pkg=' || coalesce((${lic("MIT")}),'none')`);
    expect(r.err).toBe("");
    expect(r.val("first")).toBe("none");
    expect(r.val("held")).toBe("held");
    expect(r.val("flag")).toBe("BSD-3-Clause>SSPL-1.0:true");
    expect(r.val("held_notices")).toBe("0");
    expect(r.val("sent")).toBe("sent");
    expect(r.val("same")).toBe("none");
    expect(r.val("chair")).toBe("1");
    expect(r.val("viewer")).toBe("0");
    expect(r.val("reset")).toBe("null|null");
    expect(r.val("new_pkg")).toBe("none");
  });

  test("end of support: owner notice at 6 and 3 months, once each, only after the delivery hold is released", async () => {
    // End date ~5 months away: the 6-month notice is due; then ~2 months away: the 3-month one.
    const setEol = (months: number) =>
      `UPDATE public.technology_lifecycle SET eol_releases='${releases("X")}'::jsonb WHERE item_id='lc-node';
UPDATE public.technology_lifecycle SET eol_releases=jsonb_set(eol_releases,'{0,eolFrom}',to_jsonb(((now() AT TIME ZONE 'Asia/Riyadh')::date + interval '${months} months')::date::text)) WHERE item_id='lc-node'`;
    const cycle = `SELECT public.lifecycle_finish((public.lifecycle_claim(1)->>'token')::uuid,'{}')`;
    const r = await run(String.raw`
SELECT pg_temp.on('lifecycle_data');
SELECT pg_temp.as_user('${OWNER}');
SELECT public.lifecycle_set_sources('lc-node','nodejs','22',NULL,NULL,NULL);
SELECT pg_temp.as_owner();
UPDATE public.technology_lifecycle SET eol_matched='nodejs' WHERE item_id='lc-node';
${setEol(5)};
SELECT pg_temp.as_service();
SELECT 'held=' || ((${cycle})->>'eolNoticesDue') || ':' || ((${cycle})->>'delivery');
SELECT pg_temp.as_owner();
SELECT 'held_rows=' || count(*) FROM public.notifications WHERE dedupe_key LIKE 'lifecycle:eol:%';
UPDATE public.lifecycle_state SET delivery_released=true;
SELECT pg_temp.as_service();
SELECT 'six=' || ((${cycle})->>'eolNoticesSent');
SELECT 'again=' || ((${cycle})->>'eolNoticesSent');
SELECT pg_temp.as_owner();
${setEol(2)};
SELECT pg_temp.as_service();
SELECT 'three=' || ((${cycle})->>'eolNoticesSent');
SELECT pg_temp.as_owner();
SELECT 'owner_rows=' || string_agg(right(dedupe_key,2), ',' ORDER BY id) FROM public.notifications WHERE user_id='${OWNER}' AND dedupe_key LIKE 'lifecycle:eol:lc-node:22:%';
SELECT 'admin_rows=' || count(*) FROM public.notifications WHERE user_id='${ADMIN}' AND dedupe_key LIKE 'lifecycle:eol:%';
${setEol(9)};
SELECT 'far=' || count(*) FROM public.lifecycle_eol_plan((now() AT TIME ZONE 'Asia/Riyadh')::date);
SET LOCAL session_replication_role = replica;
UPDATE public.technology_stewardship SET owner_user_id=NULL WHERE item_id='lc-node';
SET LOCAL session_replication_role = origin;
${setEol(1)};
UPDATE public.technology_lifecycle SET eol_cycle='20' WHERE item_id='lc-node';
SELECT 'past=' || count(*) FROM public.lifecycle_eol_plan((now() AT TIME ZONE 'Asia/Riyadh')::date);
UPDATE public.technology_lifecycle SET eol_cycle='22' WHERE item_id='lc-node';
SELECT 'fallback_admin=' || ('${ADMIN}'::uuid = ANY(recipients)) FROM public.lifecycle_eol_plan((now() AT TIME ZONE 'Asia/Riyadh')::date)`);
    expect(r.err).toBe("");
    expect(r.val("held")).toBe("1:held");
    expect(r.val("held_rows")).toBe("0");
    expect(r.val("six")).toBe("1");
    expect(r.val("again")).toBe("0");
    expect(r.val("three")).toBe("1");
    expect(r.val("owner_rows")).toBe("6m,3m");
    expect(r.val("admin_rows")).toBe("0");
    expect(r.val("far")).toBe("0");
    expect(r.val("past")).toBe("0");
    expect(r.val("fallback_admin")).toBe("true");
  });
});
