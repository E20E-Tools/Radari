import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// Held licence-notice queue (drizzle/migrations/0159_lifecycle_licence_notice_queue.sql, review
// 2026-11-27 M3) on top of the installed lifecycle data (0152), inside one rolled-back transaction.
// Run alone: bun run test:db:current src/lib/lifecycle-licence-queue.db.test.ts
const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const migration = read("../../drizzle/migrations/0152_lifecycle_data.sql");
const staged = read("../../drizzle/migrations/0159_lifecycle_licence_notice_queue.sql");
// Same starting point as lifecycle-data.db.test.ts: the snapshot has 0152's objects; re-run only its
// INSERTs (switches and settings rows). On an older snapshot the whole migration is applied.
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
const base = installed
  ? (migration.match(/^INSERT INTO public\.[a-z_]+[^;]*;/gm) ?? []).join("\n")
  : migration;

const ADMIN = "1d000000-0000-4000-8000-000000000001";
const EDITOR = "1d000000-0000-4000-8000-000000000002";
const VIEWER = "1d000000-0000-4000-8000-000000000003";
const CHAIR = "1d000000-0000-4000-8000-000000000005";
const users = [ADMIN, EDITOR, VIEWER, CHAIR];

const seed = String.raw`
INSERT INTO auth.users(id,email,aud,role,instance_id) VALUES
${users.map((u, i) => `('${u}','lq-${i}@fixture.invalid','authenticated','authenticated','00000000-0000-0000-0000-000000000000')`).join(",\n")}
ON CONFLICT (id) DO NOTHING;
DELETE FROM public.user_roles WHERE user_id IN (${users.map((u) => `'${u}'`).join(",")});
INSERT INTO public.user_roles(user_id,role) VALUES ('${ADMIN}','admin'),('${EDITOR}','editor'),('${VIEWER}','viewer'),('${CHAIR}','editor');
INSERT INTO public.radar_items(id,data) VALUES
 ('lq-redis','{"name":"Redis","quadrant":"platforms","ring":"adopt"}'),
 ('lq-elastic','{"name":"Elasticsearch","quadrant":"platforms","ring":"adopt"}')
ON CONFLICT (id) DO UPDATE SET data=excluded.data;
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
 UPDATE public.feature_flags SET enabled=true WHERE key=_k $$;
-- One job run: claim, record the licence facts for one item, finish. Returns the record reply and
-- the finish result.
CREATE FUNCTION pg_temp.run_licence(_item text, _lic text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE t uuid; rec jsonb; fin jsonb;
BEGIN
 t := (public.lifecycle_claim(10)->>'token')::uuid;
 rec := public.lifecycle_record(t, _item, jsonb_build_object('licence', jsonb_build_object('value', _lic)));
 fin := public.lifecycle_finish(t, '{}');
 RETURN jsonb_build_object('notice', coalesce(rec->>'committeeNotice','none'), 'sent', fin->>'licenceNoticesSent');
END $$;
CREATE FUNCTION pg_temp.run_empty() RETURNS text LANGUAGE sql AS $$
 SELECT public.lifecycle_finish((public.lifecycle_claim(1)->>'token')::uuid,'{}')->>'licenceNoticesSent' $$;`;

async function run(sql: string) {
  const p = Bun.spawn(["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1"], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  // The migration is applied twice (idempotent); its "already exists" notices are not errors.
  p.stdin.write(
    `BEGIN;\nSET LOCAL client_min_messages = warning;\n${base}\n${staged}\n${staged}\n${seed}\n${sql};\nROLLBACK;`,
  );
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

const setup = String.raw`
SELECT pg_temp.on('lifecycle_data'); SELECT pg_temp.on('governance_committee');
UPDATE public.gov_settings SET notices_released=false;
SELECT pg_temp.as_user('${EDITOR}');
SELECT public.lifecycle_set_sources('lq-redis','redis',NULL,'npm','redis',NULL);
SELECT public.lifecycle_set_sources('lq-elastic','elasticsearch',NULL,'npm','elasticsearch',NULL);
SELECT pg_temp.as_service();`;
const chairNotices = (item: string) =>
  `(SELECT count(*) FROM public.notifications WHERE user_id='${CHAIR}' AND kind='committee' AND item_id='${item}' AND dedupe_key LIKE 'lifecycle:licence:%')`;

describe.skipIf(!isolated)("held licence notices are queued (0159, M3)", () => {
  test("a change found while held is queued, sent once after release, never while held", async () => {
    const r = await run(String.raw`${setup}
SELECT 'first=' || (pg_temp.run_licence('lq-redis','BSD-3-Clause')->>'notice');
SELECT 'held=' || (pg_temp.run_licence('lq-redis','SSPL-1.0')->>'notice');
SELECT pg_temp.as_owner();
SELECT 'queued=' || count(*) || ':' || min(licence_from) || '>' || min(licence_to) FROM public.lifecycle_licence_notice_queue WHERE item_id='lq-redis' AND settled_at IS NULL;
SELECT 'notified_while_held=' || ${chairNotices("lq-redis")};
SELECT pg_temp.as_service();
SELECT 'held_run_sent=' || pg_temp.run_empty();
SELECT pg_temp.as_owner();
UPDATE public.gov_settings SET notices_released=true;
SELECT pg_temp.as_service();
SELECT 'release_run_sent=' || pg_temp.run_empty();
SELECT 'again_sent=' || pg_temp.run_empty();
SELECT pg_temp.as_owner();
SELECT 'chair=' || ${chairNotices("lq-redis")};
SELECT 'chair_text=' || min(title_en) FROM public.notifications WHERE user_id='${CHAIR}' AND dedupe_key LIKE 'lifecycle:licence:%';
SELECT 'viewer=' || count(*) FROM public.notifications WHERE user_id='${VIEWER}' AND dedupe_key LIKE 'lifecycle:licence:%';
SELECT 'outcome=' || string_agg(outcome, ',') FROM public.lifecycle_licence_notice_queue WHERE item_id='lq-redis';
SELECT pg_temp.as_service();
SELECT 'live=' || (pg_temp.run_licence('lq-redis','AGPL-3.0-only')->>'notice');
SELECT pg_temp.as_owner();
SELECT 'live_queued=' || count(*) FROM public.lifecycle_licence_notice_queue WHERE licence_to='AGPL-3.0-only';
SELECT 'chair_after_live=' || ${chairNotices("lq-redis")}`);
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    expect(r.val("first")).toBe("none"); // a first licence is never a change
    expect(r.val("held")).toBe("held");
    expect(r.val("queued")).toBe("1:BSD-3-Clause>SSPL-1.0");
    expect(r.val("notified_while_held")).toBe("0");
    expect(r.val("held_run_sent")).toBe("0");
    expect(r.val("release_run_sent")).toBe("1");
    expect(r.val("again_sent")).toBe("0"); // once only
    expect(r.val("chair")).toBe("1");
    expect(r.val("chair_text")).toBe(
      "Licence change for Redis: BSD-3-Clause → SSPL-1.0. Check the terms before new use.",
    );
    expect(r.val("viewer")).toBe("0"); // committee readers only, as for live notices
    expect(r.val("outcome")).toBe("sent");
    expect(r.val("live")).toBe("sent"); // released: sent directly, as before
    expect(r.val("live_queued")).toBe("0");
    expect(r.val("chair_after_live")).toBe("2");
  });

  test("a queued change that no longer holds is closed as superseded, not announced", async () => {
    const r = await run(String.raw`${setup}
SELECT pg_temp.run_licence('lq-redis','BSD-3-Clause');
SELECT pg_temp.run_licence('lq-redis','SSPL-1.0');
SELECT pg_temp.run_licence('lq-redis','AGPL-3.0-only');
SELECT pg_temp.run_licence('lq-elastic','Apache-2.0');
SELECT pg_temp.run_licence('lq-elastic','Elastic-2.0');
SELECT pg_temp.as_user('${EDITOR}');
-- A changed source clears the earlier facts, so Elasticsearch's held change no longer applies.
SELECT public.lifecycle_set_sources('lq-elastic','elasticsearch',NULL,'PyPI','elasticsearch',NULL);
SELECT pg_temp.as_owner();
SELECT 'pending=' || count(*) FROM public.lifecycle_licence_notice_queue WHERE settled_at IS NULL;
UPDATE public.gov_settings SET notices_released=true;
SELECT pg_temp.as_service();
SELECT 'sent=' || pg_temp.run_empty();
SELECT pg_temp.as_owner();
SELECT 'outcomes=' || string_agg(item_id || ':' || licence_to || ':' || outcome, ',' ORDER BY item_id, licence_to) FROM public.lifecycle_licence_notice_queue;
SELECT 'chair_redis=' || ${chairNotices("lq-redis")};
SELECT 'chair_elastic=' || ${chairNotices("lq-elastic")};
SELECT 'chair_redis_text=' || min(title_en) FROM public.notifications WHERE user_id='${CHAIR}' AND item_id='lq-redis' AND dedupe_key LIKE 'lifecycle:licence:%'`);
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    expect(r.val("pending")).toBe("3");
    expect(r.val("sent")).toBe("1");
    expect(r.val("outcomes")).toBe(
      "lq-elastic:Elastic-2.0:superseded,lq-redis:AGPL-3.0-only:sent,lq-redis:SSPL-1.0:superseded",
    );
    expect(r.val("chair_redis")).toBe("1");
    expect(r.val("chair_elastic")).toBe("0");
    expect(r.val("chair_redis_text")).toContain("SSPL-1.0 → AGPL-3.0-only");
  });

  test("governance off also holds; the switch for lifecycle data gates the release", async () => {
    const r = await run(String.raw`${setup}
SELECT pg_temp.as_owner();
UPDATE public.gov_settings SET notices_released=true;
-- The switch is on by default and may have no flag row yet, so upsert it off.
INSERT INTO public.feature_flags(key,enabled,audience,reason) VALUES ('governance_committee',false,'everyone','Rehearsal off')
  ON CONFLICT (key) DO UPDATE SET enabled=false;
SELECT pg_temp.as_service();
SELECT pg_temp.run_licence('lq-redis','BSD-3-Clause');
SELECT 'gov_off=' || (pg_temp.run_licence('lq-redis','SSPL-1.0')->>'notice');
SELECT 'gov_off_sent=' || pg_temp.run_empty();
SELECT pg_temp.as_owner();
SELECT pg_temp.on('governance_committee');
SELECT 'direct_release=' || public.lifecycle_licence_notices_release();
SELECT 'chair=' || ${chairNotices("lq-redis")}`);
    expect(r.err).toBe("");
    expect(r.val("gov_off")).toBe("held");
    expect(r.val("gov_off_sent")).toBe("0");
    expect(r.val("direct_release")).toBe("1");
    expect(r.val("chair")).toBe("1");
  });

  test("browsers can neither read the queue nor release it", async () => {
    const r = await run(String.raw`${setup}
SELECT pg_temp.as_user('${ADMIN}');
SELECT 'admin_read=' || pg_temp.try('SELECT count(*) FROM public.lifecycle_licence_notice_queue');
SELECT 'admin_release=' || pg_temp.try('SELECT public.lifecycle_licence_notices_release()');
SELECT 'admin_write=' || pg_temp.try($q$INSERT INTO public.lifecycle_licence_notice_queue(event_key,item_id,licence_from,licence_to,message) VALUES ('lifecycle:licence:x','lq-redis','a','b','c')$q$);
SELECT pg_temp.as_owner();
SELECT 'anon_select=' || has_table_privilege('anon','public.lifecycle_licence_notice_queue','SELECT');
SELECT 'auth_select=' || has_table_privilege('authenticated','public.lifecycle_licence_notice_queue','SELECT');
SELECT 'rls=' || relrowsecurity FROM pg_class WHERE oid='public.lifecycle_licence_notice_queue'::regclass;
SELECT 'definer=' || count(*) FROM pg_proc WHERE proname IN ('lifecycle_licence_notices_release','lifecycle_record','lifecycle_finish') AND prosecdef AND proconfig::text LIKE '%pg_temp%'`);
    expect(r.err).toBe("");
    expect(r.val("admin_read")).toContain("permission denied");
    expect(r.val("admin_release")).toContain("permission denied");
    expect(r.val("admin_write")).toContain("permission denied");
    expect(r.val("anon_select")).toBe("false");
    expect(r.val("auth_select")).toBe("false");
    expect(r.val("rls")).toBe("true");
    expect(r.val("definer")).toBe("3");
  });
});
