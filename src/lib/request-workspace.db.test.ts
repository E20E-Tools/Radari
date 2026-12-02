import { test, expect } from "bun:test";
import { stopServer } from "../../scripts/isolated-browser-run";
import { isDisposableDatabase } from "../../scripts/disposable-db";
const isolated =
  process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB && isDisposableDatabase(process.env);
test("full request browser acceptance on isolated data", async () => {
  if (!isolated) throw new Error("Disposable database required");
  const env = {
    ...process.env,
    VITE_SUPABASE_URL: "https://e2e-isolated-local.supabase.co",
    VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_e2e_local_only",
    VITE_SUPABASE_PROJECT_ID: "e2e",
    SUPABASE_URL: "http://127.0.0.1:54999",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_e2e_local_only",
    SUPABASE_SERVICE_ROLE_KEY: "e2e-not-a-real-key",
    HTTP_PROXY: "http://127.0.0.1:9",
    HTTPS_PROXY: "http://127.0.0.1:9",
    NO_PROXY: "localhost,127.0.0.1",
    E2E_APP_URL: "http://localhost:8091",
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
      "8091",
      "--strictPort",
    ],
    { env, stdout: "ignore", stderr: "ignore" },
  );
  try {
    let ready = false;
    for (let i = 0; i < 90; i++) {
      try {
        ready = (await fetch(env.E2E_APP_URL + "/auth", { signal: AbortSignal.timeout(3000) })).ok;
      } catch {
        ready = false;
      }
      if (ready) break;
      await Bun.sleep(1000);
    }
    expect(ready).toBe(true);
    const browser = Bun.spawn(["python3", "scripts/request-workspace-browser.py"], {
      env,
      stdout: "pipe",
      stderr: "pipe",
    });
    const [out, err, code] = await Promise.all([
      new Response(browser.stdout).text(),
      new Response(browser.stderr).text(),
      browser.exited,
    ]);
    console.log(out + err);
    expect(code).toBe(0);
    expect(out).toContain("Request workspace browser passed");
  } finally {
    await stopServer(server);
  }
}, 600000);
const admin = "ee000001-0000-4000-8000-000000000001",
  editor = "ee000002-0000-4000-8000-000000000002",
  member = "ee000003-0000-4000-8000-000000000003",
  other = "ee000004-0000-4000-8000-000000000004";
const as = (id: string) =>
  `set local role authenticated;select set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated"}',true);`;
const seed = `insert into auth.users(id,email) values('${admin}','admin@request.invalid'),('${editor}','editor@request.invalid'),('${member}','member@request.invalid'),('${other}','other@request.invalid');update public.user_roles set role=case when user_id='${admin}' then 'admin'::public.app_role when user_id='${editor}' then 'editor'::public.app_role else 'viewer'::public.app_role end where user_id in('${admin}','${editor}','${member}','${other}');insert into public.radar_config(key,value) values('categories','[{"id":"tools","name":"Tools"},{"id":"data","name":"Data"}]') on conflict(key) do update set value=excluded.value;update public.feature_flags set enabled=true where key='requests';update public.governance_policy set allow_self_approval=true;insert into public.request_department_grants values('${member}','tools','${admin}'),('${other}','data','${admin}');insert into public.request_security_grants values('${admin}','${admin}');`;
const item = (ring = "trial", quadrant = "tools") =>
  JSON.stringify({
    id: "draft",
    name: "Request fixture",
    nameAr: "",
    ring,
    quadrant,
    status: "new",
    tags: [],
    history: [],
    description: "Fixture",
    descriptionAr: "",
    rationale: "Pilot",
    rationaleAr: "",
    license: "Opensource",
    securityStatus: "",
  });
const save = (ring = "trial", quadrant = "tools") =>
  `select public.request_workspace_save(null,null,null,'${item(ring, quadrant)}','Requester','Pilot workloads','Pilot justification')`;
async function run(body: string) {
  if (!isolated) throw new Error("Disposable database required");
  const p = Bun.spawn(
    ["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", `begin;${seed}${body};rollback;`],
    { stdout: "pipe", stderr: "pipe" },
  );
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { ok: code === 0, out: out + err };
}
test("department contributor can add only inside assigned radar section", async () => {
  expect((await run(`${as(member)}${save()}`)).ok).toBe(true);
  const denied = await run(`${as(member)}${save("trial", "data")}`);
  expect(denied.ok).toBe(false);
  expect(denied.out).toContain("quadrant_not_allowed");
});
test("Modify has full request creation rights outside assigned direct-edit quadrants", async () => {
  const r = await run(
    `insert into public.editor_quadrants values('${editor}','tools');${as(editor)}${save("trial", "data")}`,
  );
  expect(r.ok, r.out).toBe(true);
});
test("only admin decides and directly applies a non-Adopt request", async () => {
  const denied = await run(
    `${as(member)}${save()};${as(editor)}select public.request_workspace_decide((select id from public.technology_requests where payload->>'name'='Request fixture' limit 1),1,'approve','Reviewed');`,
  );
  expect(denied.ok).toBe(false);
  expect(denied.out).toContain("admin_only");
  const r = await run(
    `${as(member)}${save()};${as(admin)}select public.request_workspace_decide((select id from public.technology_requests where payload->>'name'='Request fixture' limit 1),1,'approve','Reviewed');reset role;select count(*) from public.radar_items where data->>'name'='Request fixture';`,
  );
  expect(r.ok, r.out).toBe(true);
  expect(r.out.trim().split(/\r?\n/).at(-1)).toBe("1");
});
test("Adopt waits for second Cybersecurity approval and same authorized admin may approve", async () => {
  const r = await run(
    `${as(member)}${save("adopt")};${as(admin)}select public.request_workspace_decide((select id from public.technology_requests where payload->>'name'='Request fixture' limit 1),1,'approve','Admin reviewed');reset role;select count(*) from public.radar_items;${as(admin)}select public.request_workspace_decide((select id from public.technology_requests where payload->>'name'='Request fixture' limit 1),(select revision from public.technology_requests where payload->>'name'='Request fixture' limit 1),'security_approve','Security reviewed');reset role;select data->>'securityStatus' from public.radar_items where data->>'name'='Request fixture';`,
  );
  expect(r.ok, r.out).toBe(true);
  expect(r.out).toContain('"stage": "security"');
  expect(r.out.trim().split(/\r?\n/).at(-1)).toBe("Approved");
});
test("ungranted cybersecurity cannot approve and stale request revision is refused", async () => {
  const r = await run(
    `${as(member)}${save("adopt")};${as(admin)}select public.request_workspace_decide((select id from public.technology_requests where payload->>'name'='Request fixture' limit 1),1,'approve','Reviewed');select public.request_workspace_decide((select id from public.technology_requests where payload->>'name'='Request fixture' limit 1),1,'security_approve','Security');`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("stale_revision");
});
test("other department cannot read request and legacy application cannot bypass workflow", async () => {
  const r = await run(
    `${as(member)}${save()};${as(other)}select count(*) from public.technology_requests;`,
  );
  expect(r.ok, r.out).toBe(true);
  expect(r.out.trim().split(/\r?\n/).at(-1)).toBe("0");
  const bypass = await run(
    `${as(member)}${save("adopt")};${as(admin)}select public.technology_request_apply((select id from public.technology_requests where payload->>'name'='Request fixture' limit 1));`,
  );
  expect(bypass.ok).toBe(false);
  expect(bypass.out).toContain("permission denied for function technology_request_apply");
});
test("license and six-month review maximum enforced by SQL", async () => {
  const bad = item().replace("Opensource", "MIT");
  expect(
    (
      await run(
        `${as(member)}select public.request_workspace_save(null,null,null,'${bad}','Requester','Pilot','Reason');`,
      )
    ).ok,
  ).toBe(false);
  const r = await run(
    `${as(member)}select public.request_workspace_save(null,null,null,'${item()}'::jsonb||jsonb_build_object('nextReviewDate',(current_date+interval '7 months')::date),'Requester','Pilot','Reason');`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("review_exceeds_six_months");
});
const requestId =
  "(select id from public.technology_requests where payload->>'name'='Request fixture' limit 1)";
const requestRevision =
  "(select revision from public.technology_requests where payload->>'name'='Request fixture' limit 1)";
test("department Cybersecurity reviewer applies Adopt only after Admin without impersonation", async () => {
  const r = await run(
    `insert into public.request_security_grants values('${other}','${admin}');insert into public.editor_quadrants values('${other}','data');${as(member)}${save("adopt")};${as(admin)}select public.request_workspace_decide(${requestId},1,'approve','Reviewed');${as(other)}select public.request_workspace_decide(${requestId},${requestRevision},'security_approve','Security reviewed');select auth.uid();reset role;select data->>'securityStatus' from public.radar_items where data->>'name'='Request fixture';select actor from public.radar_change_events where item_id in(select id from public.radar_items where data->>'name'='Request fixture');`,
  );
  expect(r.ok, r.out).toBe(true);
  expect(r.out).toContain("Approved");
  expect(r.out.trim().split(/\r?\n/).at(-1)).toBe(other);
});
test("private application bridge and forged capability rows are inaccessible", async () => {
  const a = await run(
    `${as(other)}select public.request_workspace_apply('${admin}',1,'security_approve');`,
  );
  expect(a.ok).toBe(false);
  expect(a.out).toContain("permission denied");
  const b = await run(
    `${as(other)}insert into public.request_application_receipts values(txid_current(),'${other}','forged',null,'{}');`,
  );
  expect(b.ok).toBe(false);
  expect(b.out).toContain("permission denied");
});
test("legacy submission cannot bypass department and full-form rules", async () => {
  const r = await run(
    `${as(other)}select public.submit_technology_request('add','', '${JSON.stringify({ name: "Bypass", quadrant: "tools", ring: "trial" })}');`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("versioned_workflow_required");
});
test("editing after Admin approval invalidates the second-stage approval", async () => {
  const r = await run(
    `${as(member)}${save("adopt")};${as(admin)}select public.request_workspace_decide(${requestId},1,'approve','Reviewed');${as(member)}select public.request_workspace_save(${requestId},${requestRevision},null,'${item("adopt")}','Requester','Changed pilot','Changed draft');${as(admin)}select public.request_workspace_decide(${requestId},${requestRevision},'security_approve','Security');`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("security_approval_required");
});
test("applied requests cannot apply twice", async () => {
  const r = await run(
    `${as(member)}${save()};${as(admin)}select public.request_workspace_decide(${requestId},1,'approve','Reviewed');select public.request_workspace_decide(${requestId},${requestRevision},'approve','Again');`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("request_closed");
});
test("Cybersecurity requires an explicit grant even for an admin", async () => {
  const r = await run(
    `delete from public.request_security_grants;${as(member)}${save("adopt")};${as(admin)}select public.request_workspace_decide(${requestId},1,'approve','Reviewed');select public.request_workspace_decide(${requestId},${requestRevision},'security_approve','Security');`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("security_approval_required");
});
test("revoked department rights prevent Admin application", async () => {
  const r = await run(
    `${as(member)}${save()};reset role;delete from public.request_department_grants where user_id='${member}';${as(admin)}select public.request_workspace_decide(${requestId},1,'approve','Reviewed');`,
  );
  expect(r.ok).toBe(false);
  expect(r.out).toContain("requester_access_revoked");
});
test("only admin may delegate request department and security rights", async () => {
  const denied = await run(
    `${as(editor)}select public.request_workspace_grant('${other}',array['tools'],true);`,
  );
  expect(denied.ok).toBe(false);
  expect(denied.out).toContain("admin_only");
  const allowed = await run(
    `${as(admin)}select public.request_workspace_grant('${other}',array['tools'],true);select public.request_workspace_grants('${other}');`,
  );
  expect(allowed.ok, allowed.out).toBe(true);
  expect(allowed.out).toContain('"security": true');
  expect(allowed.out).toContain('"quadrants": ["tools"]');
});
