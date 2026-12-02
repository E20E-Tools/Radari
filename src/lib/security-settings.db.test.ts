import { expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

if (!isDisposableDatabase(process.env))
  throw new Error("R05 requires the disposable database runner");
const A = "a5000000-0000-4000-8000-000000000001",
  B = "a5000000-0000-4000-8000-000000000002",
  V = "a5000000-0000-4000-8000-000000000003";
const setup = `INSERT INTO auth.users(id,email,encrypted_password) VALUES('${A}','a@r05.invalid','x'),('${B}','b@r05.invalid',NULL),('${V}','v@r05.invalid',NULL);
UPDATE public.user_roles SET role='admin' WHERE user_id IN ('${A}','${B}');
UPDATE public.user_roles SET role='viewer' WHERE user_id='${V}';
SELECT set_config('app.security_settings','on',true);
INSERT INTO public.radar_config(key,value) VALUES('settings','{"title":"Radar","requireAdminMfa":false,"signupMode":"invite_only"}')
ON CONFLICT(key) DO UPDATE SET value=excluded.value;
SELECT set_config('app.security_settings','off',true);`;
const as = (id: string, aal = "aal1") =>
  `SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated","aal":"${aal}"}',true);`;
const ver = `(SELECT updated_at FROM public.radar_config WHERE key='settings')`;
const val = (k: string) => `SELECT value->>'${k}' FROM public.radar_config WHERE key='settings';`;
function run(sql: string) {
  const r = Bun.spawnSync(
    ["psql", "-X", "-v", "ON_ERROR_STOP=1", "-At", "-c", `BEGIN; ${setup} ${sql} ROLLBACK;`],
    { stdout: "pipe", stderr: "pipe" },
  );
  const out = r.stdout
    .toString()
    .trim()
    .split(/\r?\n/)
    .filter((l) => l && !["BEGIN", "ROLLBACK"].includes(l));
  return { ok: r.exitCode === 0, last: out.at(-1), err: r.stderr.toString() };
}
const upd = (changes: string, reason = "security review", review = "NULL") =>
  `SELECT public.security_settings_update('${changes}'::jsonb,'${reason}',${ver},${review}) IS NOT NULL;`;

test("R05 ordinary appearance save still works through the existing path", () => {
  const r = run(
    `${as(A)} UPDATE public.radar_config SET value=value||'{"title":"New"}' WHERE key='settings'; ${val("title")}`,
  );
  expect(r.ok).toBe(true);
  expect(r.last).toBe("New");
});
test("R05 direct save cannot open signup or change security keys", () => {
  for (const c of [`{"signupMode":"open"}`, `{"requireAdminMfa":true}`, `{"ssoEnforced":true}`]) {
    const r = run(
      `${as(A)} UPDATE public.radar_config SET value=value||'${c}' WHERE key='settings';`,
    );
    expect(r.ok).toBe(false);
    expect(r.err).toContain("security_settings_protected");
  }
});
test("R05 forged local flag does not bypass the guard for direct saves", () => {
  const r = run(
    `${as(A)} SELECT set_config('app.security_settings','on',true); UPDATE public.radar_config SET value=value||'{"signupMode":"open"}' WHERE key='settings';`,
  );
  expect(r.err).toContain("security_settings_protected");
});
test("R05 version is issued by the database, not the client", () => {
  const r = run(
    `${as(A)} UPDATE public.radar_config SET value=value||'{"title":"T"}', updated_at='2000-01-01' WHERE key='settings'; SELECT ${ver} > '2020-01-01';`,
  );
  expect(r.last).toBe("t");
});
test("R05 reason must be at least 5 characters", () => {
  const r = run(`${as(A)} ${upd('{"requireAdminMfa":true}', "abcd")}`);
  expect(r.err).toContain("reason_required");
});
test("R05 non-admins cannot change security settings", () => {
  const r = run(`${as(V)} ${upd('{"requireAdminMfa":true}')}`);
  expect(r.err).toContain("not_authorized");
});
test("R05 strengthening change applies with reason and is audited", () => {
  const r = run(
    `${as(A)} ${upd('{"requireAdminMfa":true}')} RESET ROLE; SELECT (${val("requireAdminMfa").slice(0, -1)})||':'||(SELECT count(*) FROM public.admin_activity WHERE action='security_settings.update' AND user_id='${A}')`,
  );
  expect(r.last).toBe("true:1");
});
test("R05 stale version is rejected", () => {
  const r = run(
    `${as(A)} SELECT public.security_settings_update('{"requireAdminMfa":true}','security review','2000-01-01'::timestamptz);`,
  );
  expect(r.err).toContain("version_conflict");
});
test("R05 invalid keys and values are rejected", () => {
  for (const c of [
    `{"theme":"x"}`,
    `{"signupMode":"everyone"}`,
    `{"ssoDomain":"not a domain"}`,
    `{"allowedDomains":["bad domain"]}`,
    `{}`,
  ]) {
    expect(run(`${as(A)} ${upd(c)}`).err).toContain("invalid_changes");
  }
});
test("R05 SSO enforcement requires verified SSO and a password break-glass admin", () => {
  expect(run(`${as(A)} ${upd('{"ssoEnforced":true}')}`).err).toContain("sso_not_ready");
  const noGlass = run(
    `UPDATE auth.users SET encrypted_password=NULL WHERE id='${A}'; ${as(A)} ${upd('{"ssoEnabled":true,"ssoDomain":"corp.com","ssoEnforced":true}')}`,
  );
  expect(noGlass.err).toContain("sso_not_ready");
  expect(
    run(`${as(A)} ${upd('{"ssoEnabled":true,"ssoDomain":"corp.com","ssoEnforced":true}')}`).ok,
  ).toBe(true);
});
test("R05 opening signup without independent review is refused", () => {
  expect(run(`${as(A)} ${upd('{"signupMode":"open"}')}`).err).toContain(
    "independent_review_required",
  );
});
test("R05 requester cannot approve their own weakening request", () => {
  const r = run(
    `${as(A)} SELECT public.security_settings_review(public.security_settings_request('{"signupMode":"open"}','open signup',${ver}),true,'self approve');`,
  );
  expect(r.err).toContain("self_review_forbidden");
});
test("R05 independently approved signup opening applies once", () => {
  const r =
    run(`${as(A)} CREATE TEMP TABLE rv AS SELECT public.security_settings_request('{"signupMode":"open"}','open signup',${ver}) id;
    ${as(B)} SELECT public.security_settings_review((SELECT id FROM rv),true,'approved ok');
    ${as(A)} ${upd('{"signupMode":"open"}', "open signup", "(SELECT id FROM rv)")}
    ${val("signupMode")}`);
  expect(r.ok).toBe(true);
  expect(r.last).toBe("open");
  const again =
    run(`${as(A)} CREATE TEMP TABLE rv AS SELECT public.security_settings_request('{"signupMode":"open"}','open signup',${ver}) id;
    ${as(B)} SELECT public.security_settings_review((SELECT id FROM rv),true,'approved ok');
    ${as(A)} ${upd('{"signupMode":"open"}', "open signup", "(SELECT id FROM rv)")}
    ${upd('{"signupMode":"invite_only"}')}
    ${upd('{"signupMode":"open"}', "open signup", "(SELECT id FROM rv)")}`);
  expect(again.err).toContain("independent_review_required");
});
test("R05 approved review cannot be reused for different changes or a newer version", () => {
  const base = `${as(A)} CREATE TEMP TABLE rv AS SELECT public.security_settings_request('{"signupMode":"allowed_domains","allowedDomains":["corp.com"]}','domains',${ver}) id;
    ${as(B)} SELECT public.security_settings_review((SELECT id FROM rv),true,'approved ok'); ${as(A)}`;
  expect(
    run(`${base} ${upd('{"signupMode":"open"}', "domains", "(SELECT id FROM rv)")}`).err,
  ).toContain("independent_review_required");
  expect(
    run(
      `${base} UPDATE public.radar_config SET value=value||'{"title":"bump"}' WHERE key='settings'; ${upd('{"signupMode":"allowed_domains","allowedDomains":["corp.com"]}', "domains", "(SELECT id FROM rv)")}`,
    ).err,
  ).toContain("independent_review_required");
});
test("R05 rejected or expired reviews do not authorise weakening", () => {
  const rej =
    run(`${as(A)} CREATE TEMP TABLE rv AS SELECT public.security_settings_request('{"signupMode":"open"}','open signup',${ver}) id;
    ${as(B)} SELECT public.security_settings_review((SELECT id FROM rv),false,'not now');
    ${as(A)} ${upd('{"signupMode":"open"}', "open signup", "(SELECT id FROM rv)")}`);
  expect(rej.err).toContain("independent_review_required");
  const exp =
    run(`${as(A)} CREATE TEMP TABLE rv AS SELECT public.security_settings_request('{"signupMode":"open"}','open signup',${ver}) id;
    RESET ROLE; UPDATE public.security_setting_reviews SET expires_at=now()-interval '1 minute';
    ${as(B)} SELECT public.security_settings_review((SELECT id FROM rv),true,'approved ok');`);
  expect(exp.err).toContain("review_unavailable");
});
test("R05 disabling admin MFA needs aal2 and independent review", () => {
  const on = `RESET ROLE; SELECT set_config('app.security_settings','on',true); UPDATE public.radar_config SET value=value||'{"requireAdminMfa":true}' WHERE key='settings'; SELECT set_config('app.security_settings','off',true);`;
  expect(run(`${on} ${as(A)} ${upd('{"requireAdminMfa":false}')}`).err).toMatch(
    /mfa_required|not_authorized/,
  );
  expect(run(`${on} ${as(A, "aal2")} ${upd('{"requireAdminMfa":false}')}`).err).toContain(
    "independent_review_required",
  );
});
test("R05 review table and helpers are not directly reachable by clients", () => {
  expect(run(`${as(A)} SELECT count(*) FROM public.security_setting_reviews;`).err).toContain(
    "permission denied",
  );
  expect(
    run(`SET LOCAL ROLE anon; SELECT public.security_settings_update('{}','xxxxx',now());`).err,
  ).toContain("permission denied");
  expect(run(`${as(A)} SELECT public.security_settings_actor('xxxxx');`).err).toContain(
    "permission denied",
  );
});

test("R05 settings screen lists pending reviews for admins only, without emails", () => {
  const req = `SELECT public.security_settings_request('{"signupMode":"open"}'::jsonb,'open for pilot',${ver});`;
  const other = run(
    `${as(A)} ${req} RESET ROLE; ${as(B)} SELECT count(*)||':'||bool_and(NOT mine) FROM public.security_settings_pending();`,
  );
  expect(other.last).toBe("1:true");
  const own = run(
    `${as(A)} ${req} SELECT string_agg(row_to_json(p)::text,'') FROM public.security_settings_pending() p;`,
  );
  expect(own.last).not.toContain("@");
  expect(own.last).toContain('"mine":true');
  const viewer = run(
    `${as(A)} ${req} RESET ROLE; ${as(V)} SELECT * FROM public.security_settings_pending();`,
  );
  expect(viewer.ok).toBe(false);
  const anon = run(`SET LOCAL ROLE anon; SELECT * FROM public.security_settings_pending();`);
  expect(anon.ok).toBe(false);
});
test("R05 requester sees approved request to apply; rejected ones disappear", () => {
  const flow = (approve: boolean) =>
    `${as(A)} SELECT public.security_settings_request('{"signupMode":"open"}'::jsonb,'open for pilot',${ver});
RESET ROLE; ${as(B)} SELECT public.security_settings_review((SELECT id FROM public.security_settings_pending() LIMIT 1),${approve},'checked ok');
RESET ROLE; ${as(A)} SELECT coalesce(string_agg(status,','),'none') FROM public.security_settings_pending();`;
  expect(run(flow(true)).last).toBe("approved");
  expect(run(flow(false)).last).toBe("none");
});

const cats = `'[{"id":"tools","name":"Tools"}]'::jsonb`;
test("R05 import keeps current security values and applies other settings", () => {
  const r = run(
    `${as(A)} SELECT public.radar_replace_all('import_replace','[]'::jsonb,${cats},'{"title":"Imported","signupMode":"open","ssoEnforced":true,"requireAdminMfa":false}'::jsonb,'r05-import-1') IS NOT NULL;
SELECT (value->>'title')||'|'||(value->>'signupMode')||'|'||coalesce(value->>'ssoEnforced','absent') FROM public.radar_config WHERE key='settings';`,
  );
  expect(r.ok).toBe(true);
  expect(r.last).toBe("Imported|invite_only|absent");
});
test("R05 restoring a backup or snapshot cannot open signup", () => {
  for (const op of ["restore_backup", "restore_defaults", "replace_all"]) {
    const r = run(
      `${as(A)} SELECT public.radar_replace_all('${op}','[]'::jsonb,${cats},'{"title":"Old","signupMode":"open"}'::jsonb,'r05-${op}') IS NOT NULL; ${val("signupMode")}`,
    );
    expect(r.ok).toBe(true);
    expect(r.last).toBe("invite_only");
  }
  const snap = run(
    `INSERT INTO public.radar_snapshots(id,created_by,operation,item_count,items,categories,settings)
VALUES('a5000000-0000-4000-8000-0000000000aa','${A}','replace_all',0,'[]',${cats},'{"title":"Snap","signupMode":"open","requireAdminMfa":false}');
${as(A)} SELECT public.radar_restore_snapshot('a5000000-0000-4000-8000-0000000000aa','r05-snap-1') IS NOT NULL;
SELECT (value->>'title')||'|'||(value->>'signupMode') FROM public.radar_config WHERE key='settings';`,
  );
  expect(snap.err).toBe("");
  expect(snap.last).toBe("Snap|invite_only");
});
test("R05 a forged restore marker does not let direct saves change security values", () => {
  const r = run(
    `${as(A)} SELECT set_config('radar.source','restore_backup',true); UPDATE public.radar_config SET value=value||'{"signupMode":"open"}' WHERE key='settings';`,
  );
  expect(r.err).toContain("security_settings_protected");
});
test("R05 restored security values stay changeable through the protected path", () => {
  const r = run(
    `${as(A)} SELECT public.radar_replace_all('restore_backup','[]'::jsonb,${cats},'{"title":"Old"}'::jsonb,'r05-keep-1') IS NOT NULL; ${upd(`{"requireAdminMfa":true}`)} RESET ROLE; ${val("requireAdminMfa")}`,
  );
  expect(r.ok).toBe(true);
  expect(r.last).toBe("true");
});
