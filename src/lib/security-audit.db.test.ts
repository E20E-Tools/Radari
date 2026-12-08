// Security Audit Dashboard: access, read-only viewers, immutability, filters, bounds, retention.
// Disposable Postgres only (scripts/db-test.ts).
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";
// Each test starts real PostgreSQL sessions (about 2-5 s, more on a loaded machine), which the
// 5 s default often exceeded; a timeout also leaves sessions open that starve later files.
setDefaultTimeout(30_000);

const isolated =
  isDisposableDatabase(process.env) && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB;
async function run(body: string) {
  if (!isolated) throw new Error("security audit tests require the disposable database runner");
  const p = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", `begin; ${body}; rollback;`], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  const vals = out
    .split(/\r?\n/)
    .filter(
      (l) =>
        l &&
        !/^(BEGIN|ROLLBACK|SET|RESET|INSERT|DELETE|UPDATE|DO|ALTER)\b/.test(l) &&
        !l.startsWith("{"),
    );
  return { ok: code === 0, out: (out + err).trim(), vals };
}

const A = "e0100000-0000-4000-8000-000000000001"; // admin
const S = "e0100000-0000-4000-8000-000000000002"; // security viewer (viewer role)
const V = "e0100000-0000-4000-8000-000000000003"; // viewer without grant
const E = "e0100000-0000-4000-8000-000000000004"; // editor without grant
const users = [A, S, V, E];
const setup = `insert into auth.users(id, email, aud, role, instance_id) values
  ${users.map((u, i) => `('${u}','user${i}@secaudit.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000')`).join(",")};
  delete from public.user_roles where user_id in ('${S}','${V}','${E}');
  update public.user_roles set role='admin' where user_id='${A}';
  insert into public.user_roles(user_id, role) values ('${S}','viewer'),('${V}','viewer'),('${E}','editor');
  insert into public.security_viewers(user_id, granted_by) values ('${S}','${A}');
  do $$ begin perform public.security_event_record('unauthorized','high','invalid_api_key','/api/public/v1/technologies',
    'req-abc.1','${E}','0123456789abcdef','server','token sk-abcdefghijk123 used','server'); end $$;
  do $$ begin perform public.security_event_record('rate_limit','low','rate_limited','/api/public/radar',
    'bad id with spaces',null,'NOT-A-HASH','server','x','server'); end $$;
  do $$ begin perform public.security_event_record('csp_violation','info','script-src','/','r2',null,null,
    'client_reported','blocked inline','browser_report'); end $$;
  insert into public.admin_activity(user_id, email, action, target, outcome, source)
    values ('${E}','user3@secaudit.local','admin.denied','user_management','denied','server');
  insert into public.api_rate_limits(client_hash, endpoint, window_start, request_count, limited_count)
    values (repeat('a',64),'feed', now() - interval '1 hour', 120, 15)`;
// Setup also writes role-change rows (admin_change); count only the categories seeded here.
const SEEDED =
  "_categories => array['unauthorized','permission_denied','rate_limit','csp_violation']";
const as = (id: string) =>
  `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated","aal":"aal2"}', true)`;
const anon = `set local role anon; select set_config('request.jwt.claims', '{"role":"anon"}', true)`;

describe("security audit database rules", () => {
  test("anon, ungranted viewer and editor are refused everywhere", async () => {
    for (const who of [anon, as(V), as(E)]) {
      for (const q of [
        "select count(*) from public.security_events_search()",
        "select public.security_summary()",
        "select count(*) from public.security_events",
        "select count(*) from public.security_events_archive",
        "select count(*) from public.security_viewers_list()",
      ]) {
        const r = await run(`${setup}; ${who}; ${q}`);
        expect(r.ok, `${who.slice(0, 40)} :: ${q}`).toBe(false);
        expect(r.out).toMatch(/not_authorized|permission denied/);
      }
    }
    const access = await run(`${setup}; ${as(V)}; select public.security_access()`);
    expect(access.vals.at(-1)).toBe("f");
  });

  test("viewer reads masked events but cannot write, grant or record", async () => {
    const r = await run(`${setup}; ${as(S)};
      select public.security_access();
      select actor from public.security_events_search(_categories => array['unauthorized'], _limit => 10)
        where action = 'admin.denied'`);
    expect(r.ok, r.out).toBe(true);
    expect(r.vals).toEqual(["t", "u***@secaudit.local"]);
    for (const q of [
      "insert into public.security_events(category,severity,action,source,trust) values ('auth','info','x','x','server')",
      "update public.security_events set severity = 'info'",
      "delete from public.security_events",
      `select public.security_viewer_set('${V}', true)`,
      "select public.security_event_record('auth','info','x','','',null,null,'server','')",
      "select public.security_events_prune(false)",
      `insert into public.security_viewers(user_id) values ('${V}')`,
    ]) {
      const w = await run(`${setup}; ${as(S)}; ${q}`);
      expect(w.ok, q).toBe(false);
    }
  });

  test("admin sees full emails, grants are audited", async () => {
    const r = await run(`${setup}; ${as(A)};
      select actor from public.security_events_search(_q => 'admin.denied');
      select public.security_viewer_set('${V}', true);
      select public.security_viewer_set('${V}', false);
      reset role;
      select count(*) from public.admin_activity where action in ('security.viewer_granted','security.viewer_revoked') and target = '${V}'`);
    expect(r.ok, r.out).toBe(true);
    expect(r.vals[0]).toBe("user3@secaudit.local");
    expect(r.vals.at(-1)).toBe("2");
  });

  test("events and archive are immutable, even for the table owner", async () => {
    for (const q of [
      "update public.security_events set severity = 'info'",
      "delete from public.security_events",
      "truncate public.security_events",
      "truncate public.security_events_archive",
    ]) {
      const r = await run(`${setup}; ${q}`);
      expect(r.ok, q).toBe(false);
      expect(r.out).toMatch(/append-only/);
    }
  });

  test("event creation scrubs secrets and drops malformed ids and hashes", async () => {
    const r = await run(`${setup};
      select details from public.security_events where action = 'invalid_api_key';
      select coalesce(request_id,'null') || '|' || coalesce(ip_hash,'null') from public.security_events where action = 'rate_limited';
      select trust from public.security_events where category = 'csp_violation'`);
    expect(r.ok, r.out).toBe(true);
    expect(r.vals[0]).toBe("token [redacted] used");
    expect(r.vals[1]).toBe("null|null");
    expect(r.vals[2]).toBe("client_reported");
    const bad = await run(
      `${setup}; select public.security_event_record('nonsense','info','x','','',null,null,'server','')`,
    );
    expect(bad.ok).toBe(false);
  });

  test("filters: type, severity, user, endpoint, search and event id", async () => {
    const r = await run(`${setup}; ${as(A)};
      select count(*) from public.security_events_search(_categories => array['rate_limit']);
      select count(*) from public.security_events_search(_severities => array['info']);
      select count(*) from public.security_events_search(${SEEDED}, _user => '${E}');
      select count(*) from public.security_events_search(_resource => 'v1/tech');
      select count(*) from public.security_events_search(_q => 'blocked inline');
      select count(*) from public.security_events_search(_q => '%');
      select count(*) from public.security_events_search(_event_id => 'xx:none')`);
    expect(r.ok, r.out).toBe(true);
    // rate_limit: one recorded event + one api_rate_limits window; info: csp; user E: api key + denial
    expect(r.vals).toEqual(["2", "1", "2", "1", "1", "0", "0"]);
  });

  test("pagination is bounded and totals are reported", async () => {
    const r = await run(`${setup}; ${as(A)};
      select count(*) || '|' || max(total) from public.security_events_search(${SEEDED}, _limit => 2);
      select count(*) from public.security_events_search(${SEEDED}, _limit => 100000);
      select count(*) from public.security_events_search(${SEEDED}, _limit => 0);
      select count(*) from public.security_events_search(${SEEDED}, _offset => 999999999);
      select count(*) from public.security_events_search(${SEEDED}, _from => now() - interval '5 years')`);
    expect(r.ok, r.out).toBe(true);
    expect(r.vals[0]).toBe("2|5");
    expect(Number(r.vals[1])).toBe(5);
    expect(r.vals[2]).toBe("1");
    expect(r.vals[3]).toBe("0");
    expect(r.vals[4]).toBe("5");
  });

  test("summary aggregates without inventing failed sign-ins", async () => {
    const r = await run(`${setup}; ${as(A)};
      select ((s->>'total')::int >= 5)::text || '|' || (s->>'unauthorized') || '|' || coalesce(s->>'failedLogins','null')
        || '|' || jsonb_array_length(s->'topResources') || '|' || (s->'byCategory'->>'rate_limit')
        from public.security_summary() s`);
    expect(r.ok, r.out).toBe(true);
    expect(r.vals.at(-1)).toBe("true|2|null|4|2");
  });

  test("retention: dry run by default, archive before prune, admin log untouched", async () => {
    const old = `reset role; alter table public.security_events disable trigger security_events_immutable;
      update public.security_events set occurred_at = now() - interval '200 days' where category = 'csp_violation';
      alter table public.security_events enable trigger security_events_immutable`;
    const dry = await run(`${setup}; ${old};
      select (r->>'dryRun') || '|' || (r->>'eligible') || '|' || (r->>'deleted') from public.security_events_prune() r;
      select count(*) from public.security_events`);
    expect(dry.ok, dry.out).toBe(true);
    expect(dry.vals.slice(-2)).toEqual(["true|1|0", "3"]);
    const live = await run(`${setup}; ${old};
      select count(*) from public.admin_activity;
      select (r->>'archived') || '|' || (r->>'deleted') from public.security_events_prune(false) r;
      select count(*) from public.security_events;
      select count(*) from public.security_events_archive;
      select count(*) from public.admin_activity`);
    expect(live.ok, live.out).toBe(true);
    const v = live.vals.slice(-5);
    expect(v[1]).toBe("1|1");
    expect(v[2]).toBe("2");
    expect(v[3]).toBe("1");
    expect(v[4]).toBe(v[0]);
    const authed = await run(`${setup}; ${as(A)}; select public.security_events_prune(true)`);
    expect(authed.ok).toBe(false);
  });

  test("feature switch off refuses even admins", async () => {
    const r = await run(`${setup};
      insert into public.feature_flags(key,enabled,audience,reason) values('security_audit',false,'everyone','test')
        on conflict(key) do update set enabled=false;
      ${as(A)}; select public.security_summary()`);
    expect(r.ok).toBe(false);
  });
});
