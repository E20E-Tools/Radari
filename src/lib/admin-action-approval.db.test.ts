import { expect, test } from "bun:test";
import { stopServer } from "../../scripts/isolated-browser-run";
import { isDisposableDatabase } from "../../scripts/disposable-db";

if (!isDisposableDatabase(process.env))
  throw new Error("R03 requires the disposable database runner");
const A = "a1000000-0000-4000-8000-000000000001",
  B = "a1000000-0000-4000-8000-000000000002",
  C = "a1000000-0000-4000-8000-000000000003";
const setup = `INSERT INTO auth.users(id,email) VALUES('${A}','a@r03.invalid'),('${B}','b@r03.invalid'),('${C}','c@r03.invalid'); UPDATE public.user_roles SET role='admin' WHERE user_id IN ('${A}','${B}','${C}');`;
const as = (id: string) =>
  `SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated"}',true);`;
function run(sql: string) {
  const result = Bun.spawnSync(
    ["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", `BEGIN; ${setup} ${sql} ROLLBACK;`],
    { stdout: "pipe", stderr: "pipe" },
  );
  return {
    ok: result.exitCode === 0,
    out: (result.stdout.toString() + result.stderr.toString()).replace(/\r\n/g, "\n"),
  };
}
test("R03 direct admin demotion is denied even with a forged local flag", () => {
  const r = run(
    `${as(A)} SELECT set_config('app.approval','true',true); SELECT public.set_user_role('${B}','viewer');`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("approval_required");
});
test("R03 requester cannot approve their demotion request", () => {
  const r = run(
    `${as(A)} SELECT public.admin_account_action_request('${B}','demote','viewer'); SELECT public.admin_account_action_decide((SELECT id FROM public.admin_account_action_requests LIMIT 1),true);`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("self");
});
test("R03 target cannot approve their demotion request", () => {
  const r = run(
    `${as(A)} SELECT public.admin_account_action_request('${B}','demote','viewer'); ${as(B)} SELECT public.admin_account_action_decide((SELECT id FROM public.admin_account_action_requests LIMIT 1),true);`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("self");
});
test("R03 third admin approves once and demotion stays protected for seven days", () => {
  const r = run(
    `${as(A)} SELECT public.admin_account_action_request('${B}','demote','viewer'); ${as(C)} SELECT public.admin_account_action_decide((SELECT id FROM public.admin_account_action_requests LIMIT 1),true); RESET ROLE; SELECT role FROM public.user_roles WHERE user_id='${B}'; SELECT public.admin_recent_role('${B}'); SELECT status FROM public.admin_account_action_requests;`,
  );
  expect(r.ok).toBe(true);
  expect(r.out.split(/\r?\n/)).toContain("viewer");
  expect(r.out.split(/\r?\n/)).toContain("t");
  expect(r.out.split(/\r?\n/)).toContain("completed");
});
test("R03 suspension approval does not suspend or delete an auth account", () => {
  const r = run(
    `${as(A)} SELECT public.admin_account_action_request('${B}','suspend'); ${as(C)} SELECT public.admin_account_action_decide((SELECT id FROM public.admin_account_action_requests LIMIT 1),true); RESET ROLE; SELECT banned_until IS NULL FROM auth.users WHERE id='${B}';`,
  );
  expect(r.ok).toBe(true);
  expect(r.out.split(/\r?\n/)).toContain("approved");
  expect(r.out.split(/\r?\n/)).toContain("t");
});
test("R03 private recent-admin helper is not enumerable by a viewer", () => {
  const r = run(
    `UPDATE public.user_roles SET role='viewer' WHERE user_id='${A}'; ${as(A)} SELECT public.admin_recent_role('${B}');`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("permission denied");
});

const request = `${as(A)} SELECT public.admin_account_action_request('${B}','suspend'); ${as(C)} SELECT public.admin_account_action_decide((SELECT id FROM public.admin_account_action_requests LIMIT 1),true); RESET ROLE;`;
const enable = "UPDATE public.admin_identity_rollout SET execution_enabled=true WHERE id;";
const D = "a1000000-0000-4000-8000-000000000004",
  E = "a1000000-0000-4000-8000-000000000005";
const reviewers = `INSERT INTO auth.users(id,email) VALUES('${D}','d@r03.invalid'),('${E}','e@r03.invalid'); UPDATE public.user_roles SET role='admin' WHERE user_id IN ('${D}','${E}');`;
const reconcile = (resolution = "completed", token = "token", operator = D, quiesced = "true") =>
  `SELECT public.admin_identity_reconcile(request_id,${token},'${operator}','${E}','incident:R03:verified','${resolution}',${quiesced}) FROM public.admin_identity_executions;`;
const claim = `SELECT public.admin_identity_claim((SELECT id FROM public.admin_account_action_requests LIMIT 1),'${C}','account');`;
test("R03 requests expire after exactly 24 hours", () => {
  const r = run(
    `${as(A)} SELECT public.admin_account_action_request('${B}','suspend'); RESET ROLE; SELECT expires_at-created_at=interval '24 hours' FROM public.admin_account_action_requests; UPDATE public.admin_account_action_requests SET expires_at=now()-interval '1 second'; ${as(C)} SELECT public.admin_account_action_decide((SELECT id FROM public.admin_account_action_requests LIMIT 1),true);`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("\nt\n");
  expect(r.out).toContain("expired");
});
test("R03 rejected demotion leaves the role unchanged", () => {
  const r = run(
    `${as(A)} SELECT public.admin_account_action_request('${B}','demote','viewer'); ${as(C)} SELECT public.admin_account_action_decide((SELECT id FROM public.admin_account_action_requests LIMIT 1),false); RESET ROLE; SELECT role FROM public.user_roles WHERE user_id='${B}';`,
  );
  expect(r.ok).toBe(true);
  expect(r.out.split(/\r?\n/)).toContain("admin");
  expect(r.out.split(/\r?\n/)).toContain("rejected");
});
test("R03 inactive requester cannot authorize execution", () => {
  const r = run(
    `${request} ${enable} UPDATE auth.users SET banned_until=now()+interval '1 day' WHERE id='${A}'; ${claim}`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("requester_inactive");
});
test("R03 execution stays disabled until compatible rollout", () => {
  const r = run(`${request} ${claim}`);
  expect(r.ok).toBe(false);
  expect(r.out).toContain("rollout_disabled");
});
test("R03 signed-in users cannot claim privileged Auth work", () => {
  const r = run(`${request} ${enable} ${as(C)} ${claim}`);
  expect(r.ok).toBe(false);
  expect(r.out).toContain("permission denied");
});
test("R03 duplicate claim is rejected, not leased to another worker", () => {
  const r = run(`${request} ${enable} ${claim} ${claim}`);
  expect(r.ok).toBe(false);
  expect(r.out).toContain("in_progress");
});
test("R03 failed execution is retried by the same approver and completed once", () => {
  const r = run(
    `${request} ${enable} ${claim} SELECT public.admin_identity_finish(request_id,token,false,'apply_failed') FROM public.admin_identity_executions; SELECT public.admin_identity_claim((SELECT id FROM public.admin_account_action_requests LIMIT 1),'${C}','account',true); SELECT public.admin_identity_finish(request_id,token,true) FROM public.admin_identity_executions; SELECT public.admin_identity_finish(request_id,token,true) FROM public.admin_identity_executions; SELECT state,attempts FROM public.admin_identity_executions;`,
  );
  expect(r.ok).toBe(true);
  expect(r.out).toContain("completed|2");
});
test("R03 failed reservation prevents role changes racing an Auth operation", () => {
  const r = run(
    `${request} ${enable} ${claim} SELECT public.admin_identity_finish(request_id,token,false,'uncertain') FROM public.admin_identity_executions; UPDATE public.user_roles SET role='editor' WHERE user_id='${A}';`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("execution_busy");
});
test("R03 wrong completion token cannot release a reservation", () => {
  const r = run(
    `${request} ${enable} ${claim} SELECT public.admin_identity_finish((SELECT id FROM public.admin_account_action_requests LIMIT 1),'00000000-0000-4000-8000-000000000000',true);`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("invalid_claim");
});
test("R03 viewer cannot write approval records directly", () => {
  const r = run(
    `UPDATE public.user_roles SET role='viewer' WHERE user_id='${A}'; ${as(A)} INSERT INTO public.admin_account_action_requests(target_user,requested_by,action) VALUES('${B}','${A}','suspend');`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("permission denied");
});
test("R03 last admin cannot be demoted even through the protected decision", () => {
  const r = run(
    `UPDATE auth.users SET banned_until=now()+interval '1 day' WHERE id IN ('${A}','${C}'); UPDATE public.user_roles SET role='viewer' WHERE user_id='${B}';`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("last_admin");
});
test("R03 historical protection ends after seven days", () => {
  const r = run(
    `INSERT INTO auth.users(id,email) VALUES('a1000000-0000-4000-8000-000000000004','d@r03.invalid'); INSERT INTO public.admin_activity(target,action,details,created_at) VALUES('a1000000-0000-4000-8000-000000000004','role_update','admin -> viewer',now()-interval '8 days'); SELECT public.admin_recent_role('a1000000-0000-4000-8000-000000000004');`,
  );
  expect(r.ok).toBe(true);
  expect(r.out.split(/\r?\n/)).toContain("f");
});
test("R03 concurrent workers cannot both claim one approved operation", async () => {
  const sql = `BEGIN; ${setup} ${request} ${enable} COMMIT;`;
  const created = Bun.spawnSync(["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", sql], {
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(created.exitCode).toBe(0);
  try {
    const first = Bun.spawn(
      [
        "psql",
        "-v",
        "ON_ERROR_STOP=1",
        "-At",
        "-c",
        `BEGIN; ${claim} SELECT pg_sleep(0.2); COMMIT;`,
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    const second = Bun.spawn(
      ["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", `BEGIN; ${claim} COMMIT;`],
      { stdout: "pipe", stderr: "pipe" },
    );
    const results = await Promise.all(
      [first, second].map(async (p) => ({
        code: await p.exited,
        text: await new Response(p.stderr).text(),
      })),
    );
    expect(results.filter((r) => r.code === 0)).toHaveLength(1);
    expect(results.find((r) => r.code !== 0)?.text).toContain("in_progress");
  } finally {
    // Test-only committed fixture; this runner is marker-guarded and disposable.
    const cleanup = Bun.spawnSync(
      [
        "psql",
        "-v",
        "ON_ERROR_STOP=1",
        "-At",
        "-c",
        `DELETE FROM public.admin_identity_executions; DELETE FROM public.admin_account_action_requests; UPDATE public.admin_identity_rollout SET execution_enabled=false; INSERT INTO auth.users(id,email) VALUES('a1000000-0000-4000-8000-000000000099','guard@r03.invalid'); UPDATE public.user_roles SET role='admin' WHERE user_id='a1000000-0000-4000-8000-000000000099'; DELETE FROM auth.users WHERE id IN ('${A}','${B}','${C}');`,
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    expect(cleanup.exitCode).toBe(0);
  }
});
test("R03 third-admin approval completes through the real component and isolated RPC", async () => {
  // Own isolated dev server (the old shared preview on 8080 is retired). Outbound traffic goes to a
  // dead proxy; the script answers every backend call itself from the disposable database.
  const PORT = "8096";
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    VITE_SUPABASE_URL: "https://e2e-isolated-local.supabase.co",
    VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_e2e_local_only",
    VITE_SUPABASE_PROJECT_ID: "e2e",
    SUPABASE_URL: "http://127.0.0.1:9",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_e2e_local_only",
    SUPABASE_SERVICE_ROLE_KEY: "e2e-not-a-real-key",
    HTTP_PROXY: "http://127.0.0.1:9",
    HTTPS_PROXY: "http://127.0.0.1:9",
    NO_PROXY: "localhost,127.0.0.1",
    R03_APP_URL: `http://localhost:${PORT}`,
  };
  const server = Bun.spawn(
    [
      "bun",
      "--bun",
      "node_modules/.bin/vite",
      "dev",
      "--host",
      "localhost",
      "--port",
      PORT,
      "--strictPort",
    ],
    { env, stdout: "ignore", stderr: "ignore" },
  );
  try {
    let ready = false;
    for (let i = 0; i < 120 && !ready; i++) {
      try {
        ready = (await fetch(`${env["R03_APP_URL"]}/auth`, { signal: AbortSignal.timeout(5000) }))
          .ok;
      } catch {
        await Bun.sleep(1000);
      }
    }
    expect(ready).toBe(true);
    const p = Bun.spawn(["python3", "scripts/r03-browser.py"], {
      env,
      stdout: "pipe",
      stderr: "pipe",
    });
    const code = await p.exited;
    const output = (await new Response(p.stdout).text()) + (await new Response(p.stderr).text());
    if (code !== 0) console.error(output);
    expect(output).toContain("UI completed; role viewer");
    expect(code).toBe(0);
  } finally {
    await stopServer(server);
  }
}, 240000);
test("R03 uncertain Auth timeout cannot be blindly retried", () => {
  const r = run(
    `${request} ${enable} ${claim} SELECT public.admin_identity_finish(request_id,token,false,'uncertain') FROM public.admin_identity_executions; SELECT public.admin_identity_claim((SELECT id FROM public.admin_account_action_requests LIMIT 1),'${C}','account',true);`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("reconciliation_required");
});
test("R03 an approved delete request never permits external deletion", () => {
  const r = run(
    `${as(A)} SELECT public.admin_account_action_request('${B}','delete'); ${as(C)} SELECT public.admin_account_action_decide((SELECT id FROM public.admin_account_action_requests LIMIT 1),true); RESET ROLE; ${enable} SELECT public.admin_identity_claim((SELECT id FROM public.admin_account_action_requests LIMIT 1),'${C}','account');`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("deletion_disabled");
});
test("R03 credential approval is only complete after durable execution finish", () => {
  const r = run(
    `${enable} INSERT INTO public.admin_credential_requests(target_user,requested_by,action,new_email) VALUES('${B}','${A}','email','new@r03.invalid'); SELECT public.admin_identity_claim((SELECT id FROM public.admin_credential_requests LIMIT 1),'${C}','credential'); SELECT public.admin_identity_finish(request_id,token,true) FROM public.admin_identity_executions; SELECT state FROM public.admin_identity_executions; SELECT email FROM auth.users WHERE id='${B}';`,
  );
  expect(r.ok).toBe(true);
  expect(r.out.split(/\r?\n/)).toContain("completed");
  expect(r.out.split(/\r?\n/)).toContain("b@r03.invalid");
});

test("R03 stale demotion cannot overwrite a newer role decision", () => {
  const r = run(
    `${as(A)} SELECT public.admin_account_action_request('${B}','demote','viewer'); RESET ROLE; UPDATE public.user_roles SET role='editor' WHERE user_id='${B}'; ${as(C)} SELECT public.admin_account_action_decide((SELECT id FROM public.admin_account_action_requests LIMIT 1),true);`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("target_changed");
});
test("R03 missing demotion role is rejected before creating an approval", () => {
  const r = run(`${as(A)} SELECT public.admin_account_action_request('${B}','demote',NULL);`);
  expect(r.ok).toBe(false);
  expect(r.out).toContain("invalid_action");
});
test("R03 a missing approval decision cannot be recorded as approved", () => {
  const r = run(
    `${as(A)} SELECT public.admin_account_action_request('${B}','suspend'); ${as(C)} SELECT public.admin_account_action_decide((SELECT id FROM public.admin_account_action_requests LIMIT 1),NULL);`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("invalid_decision");
});
test("R03 a recently demoted target keeps seven-day suspension protection", () => {
  const r = run(
    `${request} ${enable} UPDATE public.user_roles SET role='viewer' WHERE user_id='${B}'; ${claim}`,
  );
  expect(r.ok).toBe(true);
  expect(r.out).toContain('"action": "suspend"');
});
test("R03 suspended third admin cannot decide a pending request", () => {
  const r = run(
    `${as(A)} SELECT public.admin_account_action_request('${B}','suspend'); RESET ROLE; UPDATE auth.users SET banned_until=now()+interval '1 day' WHERE id='${C}'; ${as(C)} SELECT public.admin_account_action_decide((SELECT id FROM public.admin_account_action_requests LIMIT 1),true);`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("forbidden");
});
test("R03 suspended approver cannot claim an approved action", () => {
  const r = run(
    `${request} ${enable} UPDATE auth.users SET banned_until=now()+interval '1 day' WHERE id='${C}'; ${claim}`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("forbidden");
});
test("R03 an approved request cannot receive a second decision", () => {
  const r = run(
    `${request} ${as(C)} SELECT public.admin_account_action_decide((SELECT id FROM public.admin_account_action_requests LIMIT 1),true);`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("not_pending");
});
for (const [label, actor] of [
  ["requester", A],
  ["target", B],
] as const) {
  test(`R03 credential ${label} cannot claim their own request`, () => {
    const r = run(
      `${enable} INSERT INTO public.admin_credential_requests(target_user,requested_by,action,new_email) VALUES('${B}','${A}','email','new@r03.invalid'); SELECT public.admin_identity_claim((SELECT id FROM public.admin_credential_requests LIMIT 1),'${actor}','credential');`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("self");
  });
}
for (const role of ["anon", "authenticated"] as const) {
  test(`R03 ${role} cannot read execution tokens or rollout controls`, () => {
    const r = run(
      `SELECT has_table_privilege('${role}','public.admin_identity_executions','SELECT'),has_table_privilege('${role}','public.admin_identity_rollout','UPDATE'),has_function_privilege('${role}','public.admin_identity_finish(uuid,uuid,boolean,text)','EXECUTE');`,
    );
    expect(r.ok).toBe(true);
    expect(r.out.split(/\r?\n/)).toContain("f|f|f");
  });
}
test("R03 retry rotates token and an old token cannot complete the new attempt", () => {
  const r = run(
    `${request} ${enable} ${claim} CREATE TEMP TABLE old_claim AS SELECT request_id,token FROM public.admin_identity_executions; SELECT public.admin_identity_finish(request_id,token,false,'apply_failed') FROM public.admin_identity_executions; SELECT public.admin_identity_claim((SELECT id FROM public.admin_account_action_requests LIMIT 1),'${C}','account',true); SELECT public.admin_identity_finish(request_id,token,true) FROM old_claim;`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("invalid_claim");
});
test("R03 null completion cannot change or release a reservation", () => {
  const r = run(
    `${request} ${enable} ${claim} SELECT public.admin_identity_finish(request_id,token,NULL) FROM public.admin_identity_executions;`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("invalid_completion");
});

const credential = `INSERT INTO public.admin_credential_requests(target_user,requested_by,action,new_email) VALUES('${B}','${A}','email','new@r03.invalid');`;
const credentialClaim = `SELECT public.admin_identity_claim((SELECT id FROM public.admin_credential_requests LIMIT 1),'${C}','credential');`;
const credentialDecision = (approve: string) =>
  `SELECT public.credential_request_decide((SELECT id FROM public.admin_credential_requests LIMIT 1),'${C}',${approve});`;

test("R03 enabled rollout refuses legacy credential approval before external execution", () => {
  const r = run(`${credential} ${enable} ${credentialDecision("true")}`);
  expect(r.ok).toBe(false);
  expect(r.out).toContain("reserved_execution_required");
});
test("R03 disabled rollout preserves the legacy third-admin approval contract", () => {
  const r = run(
    `${credential} ${credentialDecision("true")} SELECT status FROM public.admin_credential_requests; SELECT count(*) FROM public.admin_identity_executions;`,
  );
  expect(r.ok).toBe(true);
  expect(r.out.split(/\r?\n/)).toContain("approved");
  expect(r.out.split(/\r?\n/)).toContain("0");
});
test("R03 third admin can reject an unclaimed credential request while enabled", () => {
  const r = run(
    `${credential} ${enable} ${credentialDecision("false")} SELECT status FROM public.admin_credential_requests;`,
  );
  expect(r.ok).toBe(true);
  expect(r.out.split(/\r?\n/)).toContain("rejected");
});
for (const state of ["applying", "failed", "completed"] as const) {
  test(`R03 ${state} credential execution cannot be contradicted by rejection`, () => {
    const finish =
      state === "applying"
        ? ""
        : `SELECT public.admin_identity_finish(request_id,token,${state === "completed" ? "true" : "false"},${state === "failed" ? "'uncertain'" : "NULL"}) FROM public.admin_identity_executions;`;
    const r = run(
      `${credential} ${enable} ${credentialClaim} ${finish} ${credentialDecision("false")}`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("execution_reserved");
  });
}
test("R03 credential decision rejects null intent", () => {
  const r = run(`${credential} ${credentialDecision("NULL")}`);
  expect(r.ok).toBe(false);
  expect(r.out).toContain("invalid_decision");
});
test("R03 deactivated credential requester cannot authorize a legacy approval", () => {
  const r = run(
    `${credential} UPDATE auth.users SET banned_until=now()+interval '1 day' WHERE id='${A}'; ${credentialDecision("true")}`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("requester_inactive");
});
test("R03 missing credential rollout configuration refuses legacy approval", () => {
  const r = run(
    `${credential} ALTER TABLE public.admin_identity_rollout DISABLE TRIGGER identity_rollout_guard; DELETE FROM public.admin_identity_rollout; ${credentialDecision("true")}`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("rollout_unavailable");
});
test("R03 null token cannot finish privileged execution", () => {
  const r = run(
    `${request} ${enable} ${claim} SELECT public.admin_identity_finish(request_id,NULL,true) FROM public.admin_identity_executions;`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("invalid_claim");
});
for (const state of ["applying", "failed", "completed"] as const) {
  test(`R03 refused ${state} rejection preserves request and reservation exactly`, () => {
    const finish =
      state === "applying"
        ? ""
        : `SELECT public.admin_identity_finish(request_id,token,${state === "completed"},${state === "failed" ? "'uncertain'" : "NULL"}) FROM public.admin_identity_executions;`;
    const r = run(`${credential} ${enable} ${credentialClaim} ${finish}
      DO $$ DECLARE before_request jsonb; before_job jsonb; BEGIN
       SELECT to_jsonb(r) INTO before_request FROM public.admin_credential_requests r LIMIT 1;
       SELECT to_jsonb(j) INTO before_job FROM public.admin_identity_executions j LIMIT 1;
       BEGIN PERFORM public.credential_request_decide((SELECT id FROM public.admin_credential_requests LIMIT 1),'${C}',false);
        RAISE EXCEPTION 'expected denial';
       EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'execution_reserved' THEN RAISE; END IF; END;
       IF before_request IS DISTINCT FROM (SELECT to_jsonb(r) FROM public.admin_credential_requests r LIMIT 1)
        OR before_job IS DISTINCT FROM (SELECT to_jsonb(j) FROM public.admin_identity_executions j LIMIT 1)
        THEN RAISE EXCEPTION 'state changed'; END IF;
      END $$; SELECT 'preserved-${state}';`);
    expect(r.ok).toBe(true);
    expect(r.out.split(/\r?\n/)).toContain(`preserved-${state}`);
  });
}
test("R03 unrelated execution does not block an unclaimed credential rejection", () => {
  const r = run(
    `${credential} ${request} ${enable} ${claim} ${credentialDecision("false")} SELECT status FROM public.admin_credential_requests;`,
  );
  expect(r.ok).toBe(true);
  expect(r.out.split(/\r?\n/)).toContain("rejected");
});
test("R03 legacy credential decision is service-only", () => {
  const r = run(
    `SELECT has_function_privilege('anon','public.credential_request_decide(uuid,uuid,boolean)','EXECUTE'),has_function_privilege('authenticated','public.credential_request_decide(uuid,uuid,boolean)','EXECUTE'),has_function_privilege('service_role','public.credential_request_decide(uuid,uuid,boolean)','EXECUTE');`,
  );
  expect(r.ok).toBe(true);
  expect(r.out.split(/\r?\n/)).toContain("f|f|t");
});
test("R03 credential rejection and claim serialize without contradictory outcomes", async () => {
  const created = Bun.spawnSync(
    [
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-At",
      "-c",
      `BEGIN; ${setup} ${credential} ${enable} COMMIT;`,
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  expect(created.exitCode).toBe(0);
  try {
    const workers = [credentialClaim, credentialDecision("false")].map((sql) =>
      Bun.spawn(
        [
          "psql",
          "-v",
          "ON_ERROR_STOP=1",
          "-At",
          "-c",
          `BEGIN; ${sql} SELECT pg_sleep(0.1); COMMIT;`,
        ],
        { stdout: "pipe", stderr: "pipe" },
      ),
    );
    const results = await Promise.all(
      workers.map(async (p) => ({
        code: await p.exited,
        error: await new Response(p.stderr).text(),
      })),
    );
    expect(results.filter((r) => r.code === 0)).toHaveLength(1);
    expect(results.find((r) => r.code !== 0)?.error).toMatch(/execution_reserved|not_pending/);
    const read = Bun.spawnSync(
      [
        "psql",
        "-v",
        "ON_ERROR_STOP=1",
        "-At",
        "-c",
        "SELECT r.status || '|' || coalesce(j.state,'none') FROM public.admin_credential_requests r LEFT JOIN public.admin_identity_executions j ON j.request_id=r.id",
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    expect(read.exitCode).toBe(0);
    expect(["approved|applying", "rejected|none"]).toContain(read.stdout.toString().trim());
  } finally {
    const cleanup = Bun.spawnSync(
      [
        "psql",
        "-v",
        "ON_ERROR_STOP=1",
        "-At",
        "-c",
        `DELETE FROM public.admin_identity_executions; DELETE FROM public.admin_credential_requests; UPDATE public.admin_identity_rollout SET execution_enabled=false; DELETE FROM auth.users WHERE id IN ('${A}','${B}','${C}');`,
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    expect(cleanup.exitCode).toBe(0);
  }
});

for (const role of ["anon", "authenticated"]) {
  test(`R03 ${role} cannot reconcile or authorize external account operations`, () => {
    const r = run(
      `SELECT has_function_privilege('${role}','public.admin_identity_reconcile(uuid,uuid,uuid,uuid,text,text,boolean)','EXECUTE'),has_function_privilege('${role}','public.admin_identity_authorize(uuid,uuid,uuid,uuid,text,text)','EXECUTE'),has_table_privilege('${role}','public.admin_identity_reconciliations','SELECT');`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("f|f|f");
  });
}
test("R03 exact claim authorizes only its approved email intent", () => {
  const r = run(
    `${credential} ${enable} ${credentialClaim} SELECT public.admin_identity_authorize(request_id,token,'${C}','${B}','email','new@r03.invalid') FROM public.admin_identity_executions;`,
  );
  expect(r.ok).toBe(true);
  expect(r.out.split(/\r?\n/)).toContain("t");
});
for (const [label, target, action, email] of [
  ["target", A, "email", "new@r03.invalid"],
  ["action", B, "password", "new@r03.invalid"],
  ["email", B, "email", "evil@r03.invalid"],
]) {
  test(`R03 claim cannot authorize altered ${label}`, () => {
    const r = run(
      `${credential} ${enable} ${credentialClaim} SELECT public.admin_identity_authorize(request_id,token,'${C}','${target}','${action}','${email}') FROM public.admin_identity_executions;`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toMatch(/invalid_claim|intent_changed/);
  });
}
for (const [label, suffix, expected] of [
  ["null token", reconcile("completed", "NULL"), "invalid_claim"],
  ["nonindependent operator", reconcile("completed", "token", C), "independent_review_required"],
  ["unknown workers", reconcile("completed", "token", D, "false"), "evidence_required"],
  ["mismatching Auth state", reconcile(), "auth_state_mismatch"],
  [
    "remaining sessions",
    `UPDATE auth.users SET email='new@r03.invalid' WHERE id='${B}'; INSERT INTO auth.sessions(user_id) VALUES('${B}'); ${reconcile()}`,
    "sessions_remaining",
  ],
] as const) {
  test(`R03 reconciliation refuses ${label}`, () => {
    const r = run(`${reviewers} ${credential} ${enable} ${credentialClaim} ${suffix}`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain(expected);
  });
}
test("R03 verified terminal email state completes without Auth mutation or deletion", () => {
  const r = run(
    `${reviewers} ${credential} ${enable} ${credentialClaim} SELECT public.admin_identity_finish(request_id,token,false,'uncertain') FROM public.admin_identity_executions; UPDATE auth.users SET email='new@r03.invalid' WHERE id='${B}'; ${reconcile()} SELECT state FROM public.admin_identity_executions; SELECT count(*) FROM public.admin_identity_reconciliations; SELECT count(*) FROM auth.users WHERE id='${B}';`,
  );
  expect(r.ok).toBe(true);
  expect(r.out.split(/\r?\n/)).toContain("completed");
  expect(r.out.trim().endsWith("1\n1\nROLLBACK")).toBe(true);
});
test("R03 hold evidence leaves uncertain reservation and role lock intact", () => {
  const r = run(
    `${reviewers} ${credential} ${enable} ${credentialClaim} ${reconcile("hold")} UPDATE public.user_roles SET role='viewer' WHERE user_id='${D}';`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("execution_busy");
});
test("R03 password email delivery cannot be inferred from account state", () => {
  const r = run(
    `${reviewers} INSERT INTO public.admin_credential_requests(target_user,requested_by,action) VALUES('${B}','${A}','password'); ${enable} ${credentialClaim} ${reconcile()}`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("unverifiable_outcome");
});
test("R03 reconciliation evidence remains append-only even for service operations", () => {
  const r = run(
    `${reviewers} ${credential} ${enable} ${credentialClaim} ${reconcile("hold")} UPDATE public.admin_identity_reconciliations SET resolution='completed';`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("append_only");
});
test("R03 terminal suspension reconciles without deleting the target", () => {
  const r = run(
    `${reviewers} ${request} ${enable} ${claim} UPDATE auth.users SET banned_until=now()+interval '1 year' WHERE id='${B}'; ${reconcile()} SELECT status FROM public.admin_account_action_requests; SELECT count(*) FROM auth.users WHERE id='${B}';`,
  );
  expect(r.ok).toBe(true);
  expect(r.out.split(/\r?\n/)).toContain("completed");
  expect(r.out.trim().endsWith("1\nROLLBACK")).toBe(true);
});
test("R03 reconciled completion cannot be overwritten by a late failed finish", () => {
  const r = run(
    `${reviewers} ${credential} ${enable} ${credentialClaim} UPDATE auth.users SET email='new@r03.invalid' WHERE id='${B}'; ${reconcile()} SELECT public.admin_identity_finish(request_id,token,false,'uncertain') FROM public.admin_identity_executions;`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("not_applying");
});
test("R03 invalidated request status cannot authorize external Auth", () => {
  const r = run(
    `${credential} ${enable} ${credentialClaim} UPDATE public.admin_credential_requests SET status='rejected'; SELECT public.admin_identity_authorize(request_id,token,'${C}','${B}','email','new@r03.invalid') FROM public.admin_identity_executions;`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("intent_changed");
});
test("R03 null retry intent cannot reacquire a failed attempt", () => {
  const r = run(
    `${request} ${enable} ${claim} SELECT public.admin_identity_finish(request_id,token,false,'apply_failed') FROM public.admin_identity_executions; SELECT public.admin_identity_claim((SELECT id FROM public.admin_account_action_requests LIMIT 1),'${C}','account',NULL);`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("invalid_retry");
});
