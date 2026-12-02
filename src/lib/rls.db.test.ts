// Automated RLS permission tests. Each check runs as a real database role inside a rolled-back transaction.
import { describe, expect, test } from "bun:test";

async function run(body: string) {
  const p = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", `begin; ${body}; rollback;`], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { ok: code === 0, out: (out + err).trim() };
}
const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);
const hasDb = isolated && (await run("set local role anon; select 1")).ok;

const ANON = "set local role anon";
// A signed-in account with no role row (e.g. a stranger's token).
const STRANGER = `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"99999999-9999-4999-8999-999999999999","role":"authenticated"}', true)`;
const last = (s: string) => s.split(/\r?\n/).at(-2) ?? s;

describe.skipIf(!hasDb)("anonymous visitors", () => {
  test("can read the published radar", async () => {
    // Seed one published row as the owner first, so the check works on an empty test database.
    const r = await run(
      `insert into public.radar_items_public(id, data, sort) values ('seed-pub', '{"name":"X","ring":"adopt"}', 0) on conflict (id) do nothing; ${ANON}; select count(*) > 0 from public.radar_items_public`,
    );
    expect(r.out).toContain("t");
  });
  test("public projection hides security status, experts, teams, review dates and notes", async () => {
    const r = await run(
      `${ANON}; select count(*) from public.radar_items_public where data ?| array['securityStatus','techChampion','teamsUsing','nextReviewDate'] or exists (select 1 from jsonb_array_elements(data->'history') h where h ?| array['note','noteAr'])`,
    );
    expect(last(r.out)).toBe("0");
  });
  test("cannot read full radar items", async () => {
    const r = await run(`${ANON}; select count(*) from public.radar_items`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("permission denied");
  });
  test("every privileged function pins pg_temp last in its search path", async () => {
    const r = await run(
      `select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%pg_temp%')`,
    );
    expect(last(r.out)).toBe("0");
  });
  test("visitors hold no write grants on any table", async () => {
    const r = await run(
      `select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') and has_table_privilege('anon',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')`,
    );
    expect(r.ok).toBe(true);
    expect(last(r.out)).toBe("0");
  });
  for (const role of ["anon", "authenticated"]) {
    test(`${role} has no RLS-bypassing or structural table privileges anywhere in public`, async () => {
      const r = await run(
        `select coalesce(string_agg(c.relname, ',' order by c.relname),'') from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') and has_table_privilege('${role}',c.oid,'TRUNCATE,TRIGGER,REFERENCES')`,
      );
      expect(r.ok).toBe(true);
      expect(last(r.out)).toBe("");
    });
  }
  test("cannot read full radar settings", async () => {
    expect((await run(`${ANON}; select count(*) from public.radar_config`)).ok).toBe(false);
  });
  test("public settings omit security keys", async () => {
    const r = await run(
      `${ANON}; select count(*) from public.radar_config_public() where value ?| array['allowedDomains','ssoDomain','requireAdminMfa','permissionMatrix','itemDefaults','adminTabLabels']`,
    );
    expect(r.ok).toBe(true);
    expect(last(r.out)).toBe("0");
  });
  test("public login design never exposes an unvalidated enum", async () => {
    const r = await run(
      `${ANON}; select count(*) from public.radar_config_public() where key='settings' and value ? 'loginStyle' and (jsonb_typeof(value->'loginStyle') <> 'string' or value->>'loginStyle' not in ('radar','split','glass','minimal','blueprint','orbit'))`,
    );
    expect(r.ok).toBe(true);
    expect(last(r.out)).toBe("0");
  });
  test("public settings allow only empty, legacy data URI or /brand/ logos", async () => {
    const r = await run(
      `select 'logo:' || string_agg(public.radar_logo_valid(to_jsonb(v))::text, ',' order by o) from unnest(array['','/brand/logo-mh5x2k1a-abc123.png','data:image/png;base64,iVBORw0K','https://evil.example/x.png','data:image/svg+xml;base64,PHN2Zz4=','/brand/../x.png']) with ordinality t(v, o)`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("logo:true,true,true,false,false,false");
  });
  test("settings writes reject an external logo URL", async () => {
    const r = await run(
      `insert into public.radar_config(key, value) values ('settings', '{"logo":"https://evil.example/x.png"}') on conflict (key) do update set value = public.radar_config.value || excluded.value`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("invalid_logo");
  });
  for (const t of [
    "ai_provider_settings",
    "admin_activity",
    "assistant_logs",
    "technology_requests",
    "user_follows",
    "user_roles",
    "admin_bootstrap",
  ]) {
    test(`cannot read ${t}`, async () => {
      const r = await run(`${ANON}; select count(*) from public.${t}`);
      expect(r.out).toContain("permission denied");
    });
  }
  test("cannot write radar data", async () => {
    expect(
      (await run(`${ANON}; insert into public.radar_items(id, data) values ('x', '{}')`)).ok,
    ).toBe(false);
    expect((await run(`${ANON}; update public.radar_config set value = '{}'`)).ok).toBe(false);
    expect((await run(`${ANON}; delete from public.radar_items_public`)).ok).toBe(false);
  });
  test("can only log valid view/search events", async () => {
    expect(
      (
        await run(
          `${ANON}; insert into public.radar_events(kind, visitor_id) values ('view', 'v1')`,
        )
      ).ok,
    ).toBe(false);
  });
  for (const fn of [
    "public.set_user_role(gen_random_uuid(), 'admin')",
    "public.admin_list_users()",
    "public.bootstrap_admin(gen_random_uuid())",
    "public.has_role(gen_random_uuid(), 'admin')",
    "public.submit_technology_request('add', null, '{}')",
  ]) {
    test(`cannot call ${fn.split("(")[0]}`, async () => {
      const r = await run(`${ANON}; select ${fn}`);
      expect(r.out).toContain("permission denied");
    });
  }
});

describe.skipIf(!hasDb)("signed-in account without a role", () => {
  test("sees no full radar items and no other users' data", async () => {
    const r = await run(
      `${STRANGER}; select (select count(*) from public.radar_items) + (select count(*) from public.technology_requests) + (select count(*) from public.user_follows) + (select count(*) from public.admin_activity) + (select count(*) from public.user_roles)`,
    );
    expect(last(r.out)).toBe("0");
  });
  test("cannot read AI provider settings", async () => {
    expect(
      (await run(`${STRANGER}; select api_key from public.ai_provider_settings`)).out,
    ).toContain("permission denied");
  });
  test("cannot change roles or list users", async () => {
    expect(
      (await run(`${STRANGER}; select public.set_user_role(gen_random_uuid(), 'admin')`)).out,
    ).toContain("forbidden");
    expect((await run(`${STRANGER}; select * from public.admin_list_users()`)).out).toContain(
      "forbidden",
    );
  });
  test("cannot edit radar items or settings", async () => {
    const r = await run(`${STRANGER}; update public.radar_config set value = value returning key`);
    expect(r.out).not.toMatch(/categories|settings/);
    expect(
      (await run(`${STRANGER}; insert into public.radar_items(id, data) values ('x', '{}')`)).ok,
    ).toBe(false);
  });
  test("cannot review requests", async () => {
    expect(
      (
        await run(
          `${STRANGER}; select public.review_technology_request(gen_random_uuid(), 'approved', '')`,
        )
      ).out,
    ).toContain("permission denied");
  });
});

// Explicit R01 baseline; existing RPCs outside R01 are not redesigned here.
// Signatures (not just names) make a newly exposed overload fail this check.
const AUTHENTICATED_DEFINERS = `
admin_auth_events(integer)
admin_change_queue(text,integer)
admin_change_review(uuid,text,text)
admin_list_users(text,text,integer,integer)
ai_release_block(uuid)
ai_cost_report(timestamp with time zone,timestamp with time zone,text,text,uuid,text,text,integer,integer)
ai_cost_thresholds_set(integer[])
ai_price_save(text,numeric,numeric,timestamp with time zone,text)
ai_prices_list()
ai_save_budget(jsonb)
ai_suggestion_review_item(uuid,text,text)
ai_suggestion_review(uuid,text,text)
ai_unpriced_models(text[])
ai_usage_policy()
ai_usage_summary()
api_key_create(text,text[],timestamp with time zone,text,text)
api_key_revoke(uuid)
api_keys_list()
api_rate_top()
assert_admin_removable(uuid)
assessment_criteria_save(jsonb)
assessment_set_status(uuid,text)
assessment_upsert(text,text,jsonb,date,jsonb,uuid)
audit_log_export(integer)
can_access_request_path(uuid,text)
can_access_request(uuid,uuid)
can_edit_items(uuid)
can_edit_quadrant(uuid,text)
committee_access()
committee_action_upsert(uuid,uuid,uuid,text,uuid,text,date,text)
committee_agenda_reorder(uuid,uuid[])
committee_attendance_mark(uuid,uuid,text)
committee_comment_add(uuid,text)
committee_item_decide(uuid,text,text)
committee_item_links_set(uuid,jsonb)
committee_item_propose(uuid,text,text,text,text)
committee_meeting_advance(uuid,text)
committee_meeting_create(text,timestamp with time zone,text,text,uuid[])
committee_member_upsert(uuid,text,text,text,boolean,text)
committee_settings_update(text,integer)
committee_vote_set(uuid,uuid,text)
committee_action_remove(uuid)
committee_action_save(uuid,uuid,text,uuid,text,date,text)
committee_agenda_add(uuid,text,text,integer,text)
committee_agenda_remove(uuid)
committee_agenda_sources()
committee_apply_decision(uuid,integer)
committee_attendance_set(uuid,uuid,text)
committee_decision_save(uuid,text,text,text,text,text)
committee_manager_set(uuid,boolean)
committee_managers_list()
committee_meeting_delete(uuid)
committee_meeting_save(uuid,text,timestamp with time zone,text,text,text)
committee_meeting_set_status(uuid,text)
committee_member_save(uuid,text,text,text,boolean)
committee_mom_send_begin(uuid)
committee_mom_send_finish(uuid,integer,boolean,text)
committee_action_set_status(uuid,text)
committee_latest_decision(text)
committee_settings_save(text)
decision_cite(uuid,text,text,text,text,text,text)
demo_snapshot_build()
demo_snapshot_capture(text)
dependency_monitor_summary()
editor_quadrants_set(uuid,text[])
feature_actor_names(uuid[])
feature_allowed(text,uuid,text[])
feature_enabled(text,text[])
feature_flag_set(jsonb,text)
feature_flags_admin()
feature_require_operation(text)
feature_require(text,uuid)
governance_policy_save(integer,boolean,boolean,boolean,jsonb)
governance_reviewers()
governance_set_git_sync_mode(text)
guard_last_admin()
has_role(uuid,app_role)
home_layout_read()
home_layout_save(jsonb,timestamp with time zone,text,text,text)
integration_audit()
is_active_admin(uuid)
is_not_suspended(uuid)
is_role_holder(uuid)
log_client_signin()
log_radar_change()
log_role_change()
notifications_mark_read(bigint[])
notify_on_change_event()
notify_on_publication()
notify_request_stage_change_f5()
operational_health()
ops_access()
ops_error_set_status(uuid,text)
ops_errors_search(timestamp with time zone,timestamp with time zone,text[],text[],text[],text,text,text,uuid,integer,integer)
ops_errors_summary(timestamp with time zone,timestamp with time zone)
ops_health_summary(integer)
ops_monitoring_prune_preview()
ops_service_config_set(text,integer,integer,integer,integer,integer,boolean,boolean)
radar_config_public()
radar_current_publication_refresh()
radar_import_batch(text,jsonb,text)
radar_items_record_event()
radar_metrics(date,date,text)
radar_mutate_item(text,jsonb,integer,text,text)
radar_prepublish_check()
radar_relations_public()
radar_replace_all(text,jsonb,jsonb,jsonb,text,boolean)
radar_restore_snapshot(uuid,text,boolean)
radar_set_publish_policy(boolean)
reply_technology_request(uuid,text)
request_act(uuid,text,text,integer,uuid,boolean)
request_reply_authors(uuid)
request_update(uuid,jsonb,integer)
request_withdraw(uuid,text,integer)
review_complete(text,text)
review_cycle_set(text,text,integer)
review_extend(text,date,text)
review_notify_overdue()
saved_views_audit()
security_access()
security_compliance_overview()
security_events_search(timestamp with time zone,timestamp with time zone,text[],text[],uuid,text,text,text,integer,integer)
security_summary(timestamp with time zone,timestamp with time zone)
security_viewer_set(uuid,boolean)
security_viewers_list()
session_policy_ok(uuid,app_role)
set_user_role(uuid,app_role)
stewardship_upsert(text,jsonb,integer,text)
submit_technology_request(text,text,jsonb)
sync_radar_item_public()
team_webhook_enqueue()
technology_request_apply(uuid)
technology_requests_defaults()
webhook_assessment_enqueue()
webhook_retry_dead(bigint)
`
  .trim()
  .split(/\r?\n/);

const LOCAL_USER = "ababab01-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const LOCAL_TARGET = "bcbcbc01-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const seedUsers = `
  insert into auth.users(id,email,aud,role) values
  ('${LOCAL_USER}','r01-local@example.invalid','authenticated','authenticated'),
  ('${LOCAL_TARGET}','r01-target@example.invalid','authenticated','authenticated');
  update public.user_roles set role='viewer' where user_id in ('${LOCAL_USER}','${LOCAL_TARGET}')`;
const service = `set local role service_role; select set_config('request.jwt.claims','{"role":"service_role"}',true)`;
const internalCalls = [
  ["revoke_user_sessions", `public.revoke_user_sessions('${LOCAL_TARGET}')`],
  [
    "notify_users",
    `public.notify_users(array['${LOCAL_TARGET}'::uuid],'r01-forged','account_security',null,'Forged','Forged')`,
  ],
  ["notify_enqueue", "public.notify_enqueue('r01-forged','ring','r01-tech','Forged','Forged')"],
  ["notify_fanout", "public.notify_fanout(null::public.notification_outbox)"],
  ["radar_refresh_public", "public.radar_refresh_public()"],
  [
    "review_technology_request",
    "public.review_technology_request(gen_random_uuid(),'needs_info','Forged')",
  ],
  ["radar_validate_item_fields", "public.radar_validate_item_fields('{}')"],
] as const;

describe.skipIf(!hasDb)("R01 internal function boundaries on disposable database", () => {
  for (const [name, call] of internalCalls) {
    test(`${name} keeps a service-only EXECUTE ACL without PUBLIC inheritance`, async () => {
      const signature = {
        revoke_user_sessions: "revoke_user_sessions(uuid)",
        notify_users: "notify_users(uuid[],text,text,text,text,text)",
        notify_enqueue: "notify_enqueue(text,text,text,text,text)",
        notify_fanout: "notify_fanout(notification_outbox)",
        radar_refresh_public: "radar_refresh_public()",
        review_technology_request: "review_technology_request(uuid,text,text)",
        radar_validate_item_fields: "radar_validate_item_fields(jsonb)",
      }[name];
      // Check the exact overload, including PUBLIC's implicit default ACL.
      const r = await run(`select
        not has_function_privilege('anon',p.oid,'EXECUTE') and
        not has_function_privilege('authenticated',p.oid,'EXECUTE') and
        has_function_privilege('service_role',p.oid,'EXECUTE') and
        not exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
          where a.grantee=0 and a.privilege_type='EXECUTE')
        from pg_proc p where p.oid='public.${signature}'::regprocedure`);
      expect(r.ok).toBe(true);
      expect(last(r.out)).toBe("t");
      // Keep the invocation matrix below tied to the same protected function.
      expect(call.startsWith(`public.${name}(`)).toBe(true);
    });
  }
  for (const role of ["no-role", "viewer", "anon", "editor", "admin"]) {
    for (const [name, call] of internalCalls) {
      test(`${role} cannot execute ${name}`, async () => {
        const identity =
          role === "anon"
            ? ANON
            : `set local role authenticated; select set_config('request.jwt.claims','{"sub":"${LOCAL_USER}","role":"authenticated","aal":"aal2"}',true)`;
        const roleSetup =
          role === "no-role"
            ? `delete from public.user_roles where user_id='${LOCAL_USER}'`
            : `update public.user_roles set role='${role === "anon" ? "viewer" : role}' where user_id='${LOCAL_USER}'`;
        const r = await run(`${seedUsers}; ${roleSetup}; ${identity}; select ${call}`);
        expect(r.ok).toBe(false);
        expect(r.out).toContain(`permission denied for function ${name}`);
      });
    }
  }
  test("authenticated SECURITY DEFINER signatures match the explicit allowlist", async () => {
    const expected = AUTHENTICATED_DEFINERS.map((s) => `'${s}'`).join(",");
    const r = await run(`select json_build_object(
      'actual',(select coalesce(json_agg(p.oid::regprocedure::text order by p.oid::regprocedure::text),'[]') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and has_function_privilege('authenticated',p.oid,'EXECUTE')),
      'expected',(select json_agg(signature order by signature) from unnest(array[${expected}]) signature))`);
    expect(r.ok).toBe(true);
    const lists = JSON.parse(last(r.out)) as { actual: string[]; expected: string[] };
    expect(lists.actual).toEqual(lists.expected);
  });
  test("every expected allowlist signature exists in the public schema", async () => {
    const expected = AUTHENTICATED_DEFINERS.map((s) => `'${s}'`).join(",");
    const r = await run(`select coalesce(json_agg(signature order by signature),'[]')
      from unnest(array[${expected}]) signature
      where to_regprocedure('public.' || signature) is null`);
    expect(r.ok).toBe(true);
    expect(JSON.parse(last(r.out))).toEqual([]);
  });
  test("missing-signature assertion rejects a temporarily renamed allowlisted function", async () => {
    // Rename only in the disposable transaction; rollback restores the function without deleting it.
    const expected = AUTHENTICATED_DEFINERS.map((s) => `'${s}'`).join(",");
    const r =
      await run(`alter function public.ai_usage_policy() rename to r01_missing_signature_probe;
      select coalesce(json_agg(signature order by signature),'[]')
      from unnest(array[${expected}]) signature
      where to_regprocedure('public.' || signature) is null`);
    expect(r.ok).toBe(true);
    const missing = JSON.parse(last(r.out)) as string[];
    expect(missing).toEqual(["ai_usage_policy()"]);
    expect(() => expect(missing).toEqual([])).toThrow();
    const restored = await run(
      "select to_regprocedure('public.ai_usage_policy()') is not null and to_regprocedure('public.r01_missing_signature_probe()') is null",
    );
    expect(restored.ok).toBe(true);
    expect(last(restored.out)).toBe("t");
  });
  for (const owner of ["postgres"]) {
    test(`new functions created by ${owner} are private until explicitly granted`, async () => {
      const r =
        await run(`grant usage,create on schema public to ${owner}; set local role ${owner}; create function public.r01_private_probe() returns integer language sql security definer as 'select 1'; reset role;
        select not has_function_privilege('authenticated','public.r01_private_probe()','EXECUTE') and not has_function_privilege('anon','public.r01_private_probe()','EXECUTE');
        grant execute on function public.r01_private_probe() to authenticated; set local role authenticated; select public.r01_private_probe()`);
      expect(r.ok).toBe(true);
      expect(r.out.split(/\r?\n/)).toContain("t");
      expect(last(r.out)).toBe("1");
    });
  }
  test("all application functions use the creator whose defaults are private", async () => {
    const r = await run(
      `select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proowner <> 'postgres'::regrole and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')`,
    );
    expect(r.ok).toBe(true);
    expect(last(r.out)).toBe("0");
  });
  test("authorized platform procedure makes new functions private in a rollback-only rehearsal", async () => {
    const r = await run(`
      ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin
        REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;
      ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
        REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;
      grant usage,create on schema public to supabase_admin;
      set local role supabase_admin;
      create function public.r01_operator_probe() returns integer
        language sql security definer set search_path=public,pg_temp as 'select 17';
      reset role;
      select not has_function_privilege('anon','public.r01_operator_probe()','EXECUTE')
        and not has_function_privilege('authenticated','public.r01_operator_probe()','EXECUTE');
      set local role anon;
      do $$ begin
        perform public.r01_operator_probe();
        raise exception 'anonymous probe unexpectedly allowed';
      exception when insufficient_privilege then null; end $$;
      set local role authenticated;
      do $$ begin
        perform public.r01_operator_probe();
        raise exception 'authenticated probe unexpectedly allowed';
      exception when insufficient_privilege then null; end $$;
      reset role;
      grant execute on function public.r01_operator_probe() to service_role;
      set local role service_role;
      select public.r01_operator_probe()`);
    expect(r.ok).toBe(true);
    expect(r.out.split(/\r?\n/)).toContain("t");
    expect(last(r.out)).toBe("17");
    const after = await run("select to_regprocedure('public.r01_operator_probe()') is null");
    expect(after.ok).toBe(true);
    expect(last(after.out)).toBe("t");
  });
  test("platform-owned defaults are outside the application creator boundary", async () => {
    const r = await run(
      `select exists(select 1 from pg_default_acl d join pg_namespace n on n.oid=d.defaclnamespace, lateral aclexplode(d.defaclacl) a where n.nspname='public' and d.defaclobjtype='f' and pg_get_userbyid(d.defaclrole)='supabase_admin' and a.grantee='authenticated'::regrole and a.privilege_type='EXECUTE')`,
    );
    expect(r.ok).toBe(true);
    expect(last(r.out)).toBe("t");
  });
  test("RLS role helpers remain executable", async () => {
    const helpers = [
      "has_role(uuid,app_role)",
      "is_active_admin(uuid)",
      "can_edit_items(uuid)",
      "is_role_holder(uuid)",
      "is_not_suspended(uuid)",
    ];
    const r = await run(
      `select bool_and(has_function_privilege('authenticated',signature,'EXECUTE')) from unnest(array[${helpers.map((s) => `'public.${s}'`).join(",")}]) signature`,
    );
    expect(r.ok).toBe(true);
    expect(last(r.out)).toBe("t");
  });
  for (const [key, kind] of [
    ["credential-change", "account_security"],
    ["recovery-alert", "account_security"],
    ["weekly-test", "request_stage"],
  ]) {
    test(`service ${key} notification persists once and targets the recipient`, async () => {
      const call = `select public.notify_users(array['${LOCAL_TARGET}'::uuid],'r01-${key}','${kind}',null,'Local notice','Local notice')`;
      const r = await run(`${seedUsers}; ${service}; ${call}; ${call}; reset role;
        select count(*)=1 and bool_and(user_id='${LOCAL_TARGET}'::uuid and kind='${kind}') from public.notifications where dedupe_key='r01-${key}'`);
      expect(r.ok).toBe(true);
      expect(last(r.out)).toBe("t");
    });
  }
  test("service session revocation still works and leaves other sessions intact", async () => {
    const r = await run(
      `${seedUsers}; insert into auth.sessions(user_id) values('${LOCAL_TARGET}'),('${LOCAL_USER}'); ${service}; select public.revoke_user_sessions('${LOCAL_TARGET}'); reset role; select (select count(*) from auth.sessions where user_id='${LOCAL_TARGET}')=0 and (select count(*) from auth.sessions where user_id='${LOCAL_USER}')=1`,
    );
    expect(r.ok).toBe(true);
    expect(r.out.split(/\r?\n/)).toContain("1");
    expect(last(r.out)).toBe("t");
  });
  test("ring move through the real editor RPC still triggers follower notification", async () => {
    const r =
      await run(`${seedUsers}; update public.user_roles set role='editor' where user_id='${LOCAL_USER}';
      insert into public.radar_config(key,value) values('categories','[{"id":"tools"}]') on conflict(key) do update set value=excluded.value;
      insert into public.radar_items(id,data) values('r01-tech','{"id":"r01-tech","name":"Local tool","ring":"trial","quadrant":"tools"}');
      insert into public.user_follows(user_id,item_ids) values('${LOCAL_TARGET}',array['r01-tech']);
      set local role authenticated; select set_config('request.jwt.claims','{"sub":"${LOCAL_USER}","role":"authenticated","aal":"aal2"}',true);
      select public.radar_mutate_item('move','{"id":"r01-tech","name":"Local tool","ring":"assess","quadrant":"tools"}',1,'Local ring move','manage'); reset role;
      select count(*)=1 from public.notifications where user_id='${LOCAL_TARGET}' and item_id='r01-tech' and kind='ring'`);
    expect(r.ok).toBe(true);
    expect(last(r.out)).toBe("t");
  });
});
