import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);

// Staged usage discovery (drizzle/migrations/0151_usage_discovery.sql) on the current schema.
// Run alone: bun run test:db:current src/lib/usage-discovery.db.test.ts
const migration = readFileSync(
  new URL("../../drizzle/migrations/0151_usage_discovery.sql", import.meta.url),
  "utf8",
);
// The current schema snapshot contains this migration. Its switches and settings rows are
// reference data the snapshot does not carry, so re-run only the migration's INSERTs to reach
// the installed-off starting state; on an older snapshot the whole migration is applied.
const installed =
  Bun.spawnSync(["psql", "-X", "-qAt", "-c", "SELECT to_regclass('public.usage_orgs') IS NOT NULL"])
    .stdout.toString()
    .trim() === "t";
const staged = installed
  ? (migration.match(/^INSERT INTO public\.[a-z_]+[^;]*;/gm) ?? []).join("\n")
  : migration;

const A = "d7000000-0000-4000-8000-000000000001"; // admin
const E = "d7000000-0000-4000-8000-000000000002"; // editor
const V = "d7000000-0000-4000-8000-000000000003"; // viewer

const item = (id: string, name: string, ring: string) =>
  `('${id}', '{"id":"${id}","name":"${name}","quadrant":"tools","ring":"${ring}","tags":[],"history":[]}')`;

const SQL = String.raw`
BEGIN;
INSERT INTO auth.users(id, email) VALUES
  ('${A}','ud-admin@example.invalid'), ('${E}','ud-editor@example.invalid'), ('${V}','ud-viewer@example.invalid')
  ON CONFLICT (id) DO NOTHING;
INSERT INTO public.user_roles(user_id, role) VALUES ('${A}','admin'), ('${E}','editor'), ('${V}','viewer')
  ON CONFLICT (user_id) DO UPDATE SET role = excluded.role;
INSERT INTO public.radar_items(id, data) VALUES
  ${item("ud-react", "React", "adopt")}, ${item("ud-jquery", "jQuery", "hold")},
  ${item("ud-spring", "Spring Boot", "trial")}, ${item("ud-kafka", "Kafka", "adopt")},
  ${item("ud-node", "Node.js", "adopt")};
${staged}
SELECT 'radar-before:' || md5(string_agg(id || data::text || revision, ',' ORDER BY id)) FROM public.radar_items;
CREATE FUNCTION pg_temp.as_user(_u text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub',_u,'role','authenticated','aal','aal2')::text, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; RETURN 'ok'; EXCEPTION WHEN others THEN RETURN SQLERRM; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated, service_role, anon;

-- Browser roles cannot touch the tables directly.
SELECT 'grant-select:' || has_table_privilege('authenticated', 'public.usage_findings', 'SELECT');
SELECT 'grant-anon-report:' || has_function_privilege('anon', 'public.usage_report()', 'EXECUTE');
SELECT 'grant-auth-claim:' || has_function_privilege('authenticated', 'public.usage_scan_claim(int)', 'EXECUTE');
SELECT 'registry-default:' || default_on FROM public.feature_registry WHERE key = 'usage_discovery';

-- Feature off (the staged default): nothing works.
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('${A}');
SELECT 'off-report:' || pg_temp.err('SELECT public.usage_report()');
SELECT 'off-save:' || pg_temp.err($q$SELECT public.usage_org_save('acme', '', true)$q$);
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT 'off-claim:' || coalesce(public.usage_scan_claim(300)::text, 'null');
RESET ROLE;

UPDATE public.feature_flags SET enabled = true WHERE key = 'usage_discovery';

-- Roles: viewers see nothing; editors manage aliases only; admins connect organizations.
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('${V}');
SELECT 'viewer-report:' || pg_temp.err('SELECT public.usage_report()');
SELECT pg_temp.as_user('${E}');
SELECT 'editor-org:' || pg_temp.err($q$SELECT public.usage_org_save('acme', '', true)$q$);
SELECT 'editor-alias:' || pg_temp.err($q$SELECT public.usage_alias_save('ud-spring', 'maven', 'org.springframework.boot:*')$q$);
SELECT 'editor-alias-bad:' || pg_temp.err($q$SELECT public.usage_alias_save('no-such-item', 'npm', 'x')$q$);
SELECT pg_temp.as_user('${A}');
SELECT 'admin-org-bad-secret:' || pg_temp.err($q$SELECT public.usage_org_save('acme', 'GITHUB_TOKEN', true)$q$);
SELECT 'admin-org-bad-name:' || pg_temp.err($q$SELECT public.usage_org_save('acme/evil', '', true)$q$);
SELECT 'admin-org:' || pg_temp.err($q$SELECT public.usage_org_save('acme', '', true)$q$);
SELECT 'admin-org-again:' || pg_temp.err($q$SELECT public.usage_org_save('ACME', 'USAGE_GITHUB_TOKEN_ACME', true)$q$);
SELECT 'org-count:' || count(*) FROM (SELECT jsonb_array_elements(public.usage_report()->'orgs')) o;
RESET ROLE;

-- Job: claim, fence, store, finish.
SET LOCAL ROLE service_role;
CREATE TEMP TABLE lease AS SELECT public.usage_scan_claim(300) AS c;
SELECT 'claim-secret:' || (c->>'token_secret') FROM lease;
SELECT 'second-claim:' || coalesce(public.usage_scan_claim(300)::text, 'null');
SELECT 'wrong-lease:' || pg_temp.err(format($q$SELECT public.usage_scan_store_repo(%L, gen_random_uuid(), '{"name":"web"}', '[]')$q$, (SELECT c->>'org_id' FROM lease)));
SELECT 'store-web:' || public.usage_scan_store_repo((c->>'org_id')::uuid, (c->>'lease')::uuid,
  '{"name":"web","pushed_at":"2026-11-20T10:00:00Z","manifests":2}',
  '[{"ecosystem":"npm","package":"React","version":"^19.0.0","manifest":"package.json"},
    {"ecosystem":"npm","package":"react","version":"^19.0.0","manifest":"package.json"},
    {"ecosystem":"npm","package":"jquery","version":"3.7.1","manifest":"package.json"},
    {"ecosystem":"npm","package":"lodash","version":"4.17.21","manifest":"package.json"},
    {"ecosystem":"docker","package":"node","version":"22-alpine","manifest":"Dockerfile"},
    {"ecosystem":"maven","package":"org.springframework.boot:spring-boot-starter-web","version":null,"manifest":"pom.xml"}]') FROM lease;
SELECT 'store-api:' || public.usage_scan_store_repo((c->>'org_id')::uuid, (c->>'lease')::uuid,
  '{"name":"api","pushed_at":"2026-11-21T10:00:00Z","manifests":1}',
  '[{"ecosystem":"npm","package":"jquery","version":"3.6.0","manifest":"legacy/package.json"},
    {"ecosystem":"npm","package":"lodash","version":"4.17.21","manifest":"legacy/package.json"},
    {"ecosystem":"pypi","package":"requests","version":"2.32.0","manifest":"requirements.txt"}]') FROM lease;
SELECT 'bad-findings:' || pg_temp.err(format($q$SELECT public.usage_scan_store_repo(%L, %L, '{"name":"x"}', '{}')$q$, (SELECT c->>'org_id' FROM lease), (SELECT c->>'lease' FROM lease)));
SELECT 'finish:' || public.usage_scan_finish((c->>'org_id')::uuid, (c->>'lease')::uuid, 'complete', NULL, ARRAY['web','api'])::text FROM lease;
SELECT 'finish-again:' || pg_temp.err(format($q$SELECT public.usage_scan_finish(%L, %L, 'complete', NULL, ARRAY['web'])$q$, (SELECT c->>'org_id' FROM lease), (SELECT c->>'lease' FROM lease)));
SELECT 'not-due:' || coalesce(public.usage_scan_claim(300)::text, 'null');
RESET ROLE;

SELECT set_config('ud.org', (SELECT id::text FROM public.usage_orgs WHERE org = 'acme'), true) IS NOT NULL;
-- Report as the editor: exact names + aliases, drift lists, admin-only fields hidden.
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('${E}');
CREATE TEMP TABLE rep AS SELECT public.usage_report() AS r;
SELECT 'tech:' || (t->>'item_id') || '=' || (t->>'repo_count')
  FROM rep, jsonb_array_elements(r->'technologies') t ORDER BY t->>'item_id';
SELECT 'missing:' || string_agg((m->>'ecosystem') || '/' || (m->>'package') || '=' || (m->>'repo_count'), ',' ORDER BY m->>'package')
  FROM rep, jsonb_array_elements(r->'missing') m;
SELECT 'editor-secret:' || coalesce((r->'orgs'->0->>'token_secret'), 'hidden') FROM rep;
SELECT 'editor-admin:' || (r->>'is_admin') FROM rep;
-- Ignoring a package (alias without a technology) hides it from the missing list.
SELECT public.usage_alias_save(NULL, 'npm', 'lodash') IS NOT NULL;
-- "Node.js" is not an exact match for the docker image "node"; an alias maps it.
SELECT public.usage_alias_save('ud-node', 'docker', 'node') IS NOT NULL;
SELECT 'node-after-alias:' || (t->>'repo_count')
  FROM jsonb_array_elements(public.usage_report()->'technologies') t WHERE t->>'item_id' = 'ud-node';
SELECT 'missing-after-ignore:' || string_agg(m->>'package', ',' ORDER BY m->>'package')
  FROM jsonb_array_elements(public.usage_report()->'missing') m;
SELECT pg_temp.as_user('${A}');
SELECT 'admin-secret:' || (public.usage_report()->'orgs'->0->>'token_secret');
SELECT public.usage_scan_request(current_setting('ud.org')::uuid);
RESET ROLE;

-- An expired lease is fenced off; a new run sees known repos; a complete run removes vanished ones.
SET LOCAL ROLE service_role;
CREATE TEMP TABLE lease2 AS SELECT public.usage_scan_claim(300) AS c;
SELECT 'known:' || (SELECT string_agg(k, ',' ORDER BY k) FROM jsonb_object_keys(c->'known') k) FROM lease2;
RESET ROLE;
UPDATE public.usage_orgs SET lease_until = now() - interval '1 second';
SET LOCAL ROLE service_role;
SELECT 'expired-lease:' || pg_temp.err(format($q$SELECT public.usage_scan_finish(%L, %L, 'complete', NULL, ARRAY['web'])$q$, (SELECT c->>'org_id' FROM lease2), (SELECT c->>'lease' FROM lease2)));
CREATE TEMP TABLE lease3 AS SELECT public.usage_scan_claim(300) AS c;
SELECT 'partial:' || public.usage_scan_finish((c->>'org_id')::uuid, (c->>'lease')::uuid, 'partial', 'budget', ARRAY['web'])::text FROM lease3;
SELECT 'repos-after-partial:' || count(*) FROM public.usage_repos;
CREATE TEMP TABLE lease4 AS SELECT public.usage_scan_claim(300) AS c;
SELECT 'complete:' || public.usage_scan_finish((c->>'org_id')::uuid, (c->>'lease')::uuid, 'complete', NULL, ARRAY['web'])::text FROM lease4;
SELECT 'repos-after-complete:' || string_agg(name, ',') FROM public.usage_repos;
RESET ROLE;

-- Removing a technology removes its aliases; nothing above wrote the radar.
SELECT 'radar-after:' || md5(string_agg(id || data::text || revision, ',' ORDER BY id)) FROM public.radar_items;
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('${A}');
SELECT public.usage_org_remove(current_setting('ud.org')::uuid);
RESET ROLE;
SELECT 'after-remove:' || (SELECT count(*) FROM public.usage_repos) || '/' || (SELECT count(*) FROM public.usage_findings);
SELECT 'audit:' || string_agg(DISTINCT action, ',' ORDER BY action) FROM public.admin_activity WHERE action LIKE 'usage.%';
ROLLBACK;`;

describe.skipIf(!isolated)("usage discovery (staged)", () => {
  test("roles, lease fencing, matching and drift on the current schema", async () => {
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
    const val = (k: string) => lines.find((l) => l.startsWith(`${k}:`))?.slice(k.length + 1);
    for (const want of [
      "grant-select:false",
      "grant-anon-report:false",
      "grant-auth-claim:false",
      "registry-default:false",
      "off-report:not_authorized",
      "off-save:not_authorized",
      "off-claim:null",
      "viewer-report:not_authorized",
      "editor-org:not_authorized",
      "editor-alias:ok",
      "editor-alias-bad:unknown_technology",
      "admin-org:ok",
      "admin-org-again:ok",
      "org-count:1",
      "claim-secret:USAGE_GITHUB_TOKEN_ACME",
      "second-claim:null",
      "wrong-lease:lease_lost",
      "store-web:5",
      "store-api:3",
      "bad-findings:invalid_findings",
      'finish:{"removed": 0}',
      "finish-again:lease_lost",
      "not-due:null",
      "tech:ud-jquery=2",
      "tech:ud-kafka=0",
      "tech:ud-node=0",
      "tech:ud-react=1",
      "tech:ud-spring=1",
      "missing:npm/lodash=2,docker/node=1,pypi/requests=1",
      "node-after-alias:1",
      "editor-secret:hidden",
      "editor-admin:false",
      "missing-after-ignore:requests",
      "admin-secret:USAGE_GITHUB_TOKEN_ACME",
      "known:api,web",
      "expired-lease:lease_lost",
      "repos-after-partial:2",
      'complete:{"removed": 1}',
      "repos-after-complete:web",
      "after-remove:0/0",
      "audit:usage.alias_saved,usage.org_removed,usage.org_saved,usage.scan_requested",
    ])
      expect(lines).toContain(want);
    expect(out).toContain("admin-org-bad-secret:new row for relation");
    expect(out).toContain("admin-org-bad-name:new row for relation");
    expect(val("radar-after")).toBe(val("radar-before"));
  }, 60_000);
});
