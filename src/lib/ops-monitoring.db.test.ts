// Error & service monitoring: access, viewer read-only, grouping, redaction, duplicate
// suppression, incidents/recovery, alerts, append-only history and dry-run retention.
// Disposable Postgres only (scripts/db-test.ts).
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

// The access test runs dozens of real psql sessions in one test (about 5 s on a loaded
// machine), so the 5 s default failed it there; a timeout also leaves sessions open.
setDefaultTimeout(30_000);

const isolated =
  isDisposableDatabase(process.env) && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB;
async function run(body: string) {
  if (!isolated) throw new Error("monitoring tests require the disposable database runner");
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
        !l.startsWith("{") &&
        l !== "",
    );
  return { ok: code === 0, out: (out + err).trim(), vals };
}

const A = "e0200000-0000-4000-8000-000000000001"; // admin
const S = "e0200000-0000-4000-8000-000000000002"; // security viewer
const V = "e0200000-0000-4000-8000-000000000003"; // viewer without grant
const E = "e0200000-0000-4000-8000-000000000004"; // editor without grant
const users = [A, S, V, E];
const FP = "0123456789abcdef0123456789abcdef";
const rec = (fp: string, sev = "high", msg = "boom") =>
  `perform public.ops_error_record('${fp}','server','${sev}','production','1.0','/api/x','${msg}','at f (/a.ts:1:1)','server','req-1')`;
const setup = `insert into auth.users(id, email, aud, role, instance_id) values
  ${users.map((u, i) => `('${u}','user${i}@ops.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000')`).join(",")};
  delete from public.user_roles where user_id in ('${S}','${V}','${E}');
  update public.user_roles set role='admin' where user_id='${A}';
  insert into public.user_roles(user_id, role) values ('${S}','viewer'),('${V}','viewer'),('${E}','editor');
  insert into public.security_viewers(user_id, granted_by) values ('${S}','${A}');
  do $$ begin ${rec(FP)}; end $$`;
const as = (id: string) =>
  `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated","aal":"aal2"}', true)`;
const anon = `set local role anon; select set_config('request.jwt.claims', '{"role":"anon"}', true)`;
const svc = `set local role service_role; select set_config('request.jwt.claims', '{"role":"service_role"}', true)`;

describe("monitoring access", () => {
  test("anon, ungranted viewer and editor are refused everywhere", async () => {
    for (const who of [anon, as(V), as(E)]) {
      for (const q of [
        "select count(*) from public.ops_errors_search()",
        "select public.ops_errors_summary()",
        "select public.ops_health_summary()",
        "select count(*) from public.ops_error_groups",
        "select count(*) from public.ops_health_checks",
        "select count(*) from public.ops_incidents",
        "select public.ops_monitoring_prune_preview()",
      ]) {
        const r = await run(`${setup}; ${who}; ${q}`);
        expect(r.ok, `${who.slice(0, 40)} :: ${q}`).toBe(false);
        expect(r.out).toMatch(/not_authorized|permission denied/);
      }
    }
    const access = await run(`${setup}; ${as(V)}; select public.ops_access()`);
    expect(access.vals.at(-1)).toBe("f");
  });

  test("security viewer reads without stack traces and cannot change anything", async () => {
    const r = await run(`${setup}; ${as(S)};
      select public.ops_access();
      select length(stack) from public.ops_errors_search() limit 1;
      select (public.ops_health_summary()->>'isAdmin')`);
    expect(r.ok, r.out).toBe(true);
    expect(r.vals).toEqual(["t", "0", "false"]);
    for (const q of [
      `select public.ops_error_set_status((select id from public.ops_errors_search() limit 1), 'resolved')`,
      "select public.ops_service_config_set('database',300,5000,1500,2,2,true,true)",
      "select public.ops_monitoring_prune_preview()",
      `select public.ops_error_record('${FP}','server','low','production','','m','x','','server',null)`,
      "select public.ops_health_record('database','down',1,'x','scheduled')",
      "select public.ops_monitoring_prune(false)",
    ]) {
      const w = await run(`${setup}; ${as(S)}; ${q}`);
      expect(w.ok, q).toBe(false);
      expect(w.out).toMatch(/not_authorized|permission denied/);
    }
  });

  test("admin sees stack, changes status and thresholds, all audited", async () => {
    const r = await run(`${setup}; ${as(A)};
      select length(stack) > 0 from public.ops_errors_search() limit 1;
      select public.ops_error_set_status((select id from public.ops_errors_search() limit 1), 'acknowledged');
      select public.ops_service_config_set('database',600,4000,1000,3,2,false,true);
      reset role;
      select count(*) from public.admin_activity where user_id='${A}'
        and action in ('monitoring.error_status','monitoring.service_config');
      select status from public.ops_error_groups where fingerprint='${FP}';
      select interval_seconds || ',' || fail_threshold || ',' || notify from public.ops_services where key='database'`);
    expect(r.ok, r.out).toBe(true);
    expect(r.vals.filter((v) => v !== "")).toEqual(["t", "2", "acknowledged", "600,3,false"]);
  });

  test("thresholds are bounded and status values validated", async () => {
    for (const q of [
      "select public.ops_service_config_set('database',5,5000,1500,2,2,true,true)",
      "select public.ops_service_config_set('database',300,99999,1500,2,2,true,true)",
      `select public.ops_error_set_status((select id from public.ops_errors_search() limit 1), 'deleted')`,
    ]) {
      const r = await run(`${setup}; ${as(A)}; ${q}`);
      expect(r.ok, q).toBe(false);
    }
  });
});

describe("error grouping and redaction", () => {
  test("repeats increment one record; resolved recurrence reopens; ignored stays ignored", async () => {
    const r = await run(`${setup}; ${svc};
      do $$ begin ${rec(FP)}; ${rec(FP)}; end $$;
      reset role;
      select count(*) || ':' || max(occurrences) from public.ops_error_groups where fingerprint='${FP}';
      update public.ops_error_groups set status='resolved' where fingerprint='${FP}';
      do $$ begin ${rec(FP)}; end $$;
      select status from public.ops_error_groups where fingerprint='${FP}';
      update public.ops_error_groups set status='ignored' where fingerprint='${FP}';
      do $$ begin ${rec(FP)}; end $$;
      select status from public.ops_error_groups where fingerprint='${FP}';
      select sum(n) from public.ops_error_daily d join public.ops_error_groups g on g.id=d.group_id where g.fingerprint='${FP}'`);
    expect(r.ok, r.out).toBe(true);
    expect(r.vals).toEqual(["1:3", "new", "ignored", "5"]);
  });

  test("database layer also strips keys and emails; severity only escalates", async () => {
    const fp = "fedcba9876543210fedcba9876543210";
    const r = await run(`${setup}; ${svc};
      do $$ begin ${rec(fp, "high", "token sk-abcdefghijk123 for jo@ex.com")}; ${rec(fp, "low")}; end $$;
      reset role;
      select message from public.ops_error_groups where fingerprint='${fp}';
      select severity from public.ops_error_groups where fingerprint='${fp}'`);
    expect(r.ok, r.out).toBe(true);
    expect(r.vals[0]).not.toContain("sk-abcdefghijk123");
    expect(r.vals[0]).not.toContain("jo@ex.com");
    expect(r.vals[1]).toBe("high");
  });

  test("new critical error alerts admins once (deduped)", async () => {
    const fp = "11111111111111111111111111111111";
    const r = await run(`${setup}; ${svc};
      do $$ begin ${rec(fp, "critical")}; ${rec(fp, "critical")}; end $$;
      reset role;
      select count(*) from public.notifications where user_id='${A}' and kind='ops_alert'
        and dedupe_key like 'ops:error:${fp}%';
      select count(*) from public.notifications where user_id='${S}' and kind='ops_alert'`);
    expect(r.ok, r.out).toBe(true);
    expect(r.vals).toEqual(["1", "0"]);
  });

  test("AI, email and webhook ledgers feed safe-code errors; policy refusals do not", async () => {
    const r = await run(`${setup};
      insert into public.ai_usage(id, user_id, kind, request_key) values
        ('e0200000-0000-4000-8000-0000000000a1','${A}','assistant','k1'),
        ('e0200000-0000-4000-8000-0000000000a2','${A}','assistant','k2');
      update public.ai_usage set status='error', error_code='provider_http_502' where id='e0200000-0000-4000-8000-0000000000a1';
      update public.ai_usage set status='error', error_code='quota_exceeded' where id='e0200000-0000-4000-8000-0000000000a2';
      select count(*) from public.ops_error_groups where category='ai_provider';
      select message from public.ops_error_groups where category='ai_provider'`);
    expect(r.ok, r.out).toBe(true);
    expect(r.vals[0]).toBe("1");
    expect(r.vals[1]).toBe("ai_provider failure: provider_http_502");
  });
});

describe("health checks and incidents", () => {
  test("single blip does not open an incident; threshold failures do; recovery closes it", async () => {
    const r = await run(`${setup}; ${svc};
      select public.ops_health_record('database','operational',20,null,'scheduled')->>'status';
      select public.ops_health_record('database','down',5000,'timeout','scheduled')->>'event';
      select public.ops_health_record('database','down',5000,'timeout','scheduled')->>'event';
      select public.ops_health_record('database','down',5000,'timeout','scheduled')->>'status';
      select public.ops_health_record('database','operational',30,null,'scheduled')->>'event';
      select public.ops_health_record('database','operational',30,null,'scheduled')->>'event';
      reset role;
      select count(*) || ':' || bool_and(ended_at is not null) || ':' || max(failed_checks) from public.ops_incidents where service='database';
      select status || ':' || failure_count from public.ops_service_state where service='database';
      select count(*) from public.notifications where user_id='${A}' and kind='ops_alert' and dedupe_key like 'ops:incident:%'`);
    expect(r.ok, r.out).toBe(true);
    // (null events print as empty lines, which the runner drops)
    expect(r.vals).toEqual([
      "operational",
      "start",
      "down",
      "recovered",
      "1:true:3",
      "operational:3",
      "2",
    ]);
  });

  test("notifications can be turned off per service", async () => {
    const r =
      await run(`${setup}; update public.ops_services set notify=false where key='auth'; ${svc};
      select public.ops_health_record('auth','down',1,'server_error','scheduled');
      select public.ops_health_record('auth','down',1,'server_error','scheduled');
      reset role;
      select count(*) from public.ops_incidents where service='auth';
      select count(*) from public.notifications where kind='ops_alert' and dedupe_key like 'ops:incident:%'`);
    expect(r.ok, r.out).toBe(true);
    expect(r.vals.slice(-2)).toEqual(["1", "0"]);
  });

  test("interval limits polling; unknown service and status rejected", async () => {
    const r = await run(`${setup}; ${svc};
      select count(*) from public.ops_services_due();
      select public.ops_health_record('database','operational',1,null,'scheduled');
      select count(*) from public.ops_services_due() where key='database';
      select count(*) from public.ops_services_due(true) where key='database'`);
    expect(r.ok, r.out).toBe(true);
    expect(r.vals[0]).toBe("5");
    expect(r.vals.slice(-2)).toEqual(["0", "0"]);
    for (const q of [
      "select public.ops_health_record('nope','down',1,null,'scheduled')",
      "select public.ops_health_record('database','broken',1,null,'scheduled')",
    ]) {
      expect((await run(`${setup}; ${svc}; ${q}`)).ok, q).toBe(false);
    }
  });

  test("history is append-only, even for the service role", async () => {
    for (const q of [
      "update public.ops_health_checks set status='operational'",
      "delete from public.ops_health_checks",
      "truncate public.ops_health_checks",
      "update public.ops_incidents set ended_at=now()",
      "delete from public.ops_incidents",
      "truncate public.ops_error_groups",
    ]) {
      const r = await run(`${setup};
        select public.ops_health_record('database','down',1,'x','scheduled');
        select public.ops_health_record('database','down',1,'x','scheduled'); ${q}`);
      expect(r.ok, q).toBe(false);
      expect(r.out).toMatch(/append-only|permission denied|cannot truncate/);
    }
  });
});

describe("retention", () => {
  test("prune is a dry run by default and deletes only past 30 days when run explicitly", async () => {
    const old = `
      alter table public.ops_health_checks disable trigger ops_health_checks_lock;
      insert into public.ops_health_checks(service, checked_at, status, source)
        values ('database', now() - interval '40 days', 'operational', 'scheduled'),
               ('database', now() - interval '2 days', 'operational', 'scheduled');
      alter table public.ops_health_checks enable trigger ops_health_checks_lock;
      update public.ops_error_groups set last_seen = now() - interval '45 days', first_seen = now() - interval '45 days'`;
    const r = await run(`${setup}; ${old}; ${as(A)};
      select (public.ops_monitoring_prune_preview()->>'checks') || ',' || (public.ops_monitoring_prune_preview()->>'errorGroups');
      reset role;
      select count(*) from public.ops_health_checks;
      ${svc};
      select public.ops_monitoring_prune()->>'dryRun';
      select public.ops_monitoring_prune(false)->>'dryRun';
      reset role;
      select count(*) from public.ops_health_checks;
      select count(*) from public.ops_error_groups`);
    expect(r.ok, r.out).toBe(true);
    expect(r.vals).toEqual(["1,1", "2", "true", "false", "1", "0"]);
  });
});
