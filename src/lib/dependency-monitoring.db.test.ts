// Dependency monitoring database rules: service-only ingestion, replay rejection, stable dedup,
// notices OFF by default, admin-only recipients when enabled, admin/security-viewer reads.
// Disposable Postgres only (scripts/db-test.ts).
import { describe, expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

const isolated =
  isDisposableDatabase(process.env) && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB;
async function run(body: string) {
  if (!isolated)
    throw new Error("dependency monitoring tests require the disposable database runner");
  const p = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-At"], {
    stdin: new TextEncoder().encode(`begin; ${body}; rollback;`),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { ok: code === 0, out: (out + err).replace(/\r\n/g, "\n").trim() };
}

const A = "e0300000-0000-4000-8000-000000000001"; // admin
const S = "e0300000-0000-4000-8000-000000000002"; // security viewer
const V = "e0300000-0000-4000-8000-000000000003"; // viewer
const E = "e0300000-0000-4000-8000-000000000004"; // editor
const setup = `insert into auth.users(id, email, aud, role, instance_id) values
  ${[A, S, V, E].map((u, i) => `('${u}','dep${i}@dep.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000')`).join(",")};
  delete from public.user_roles where user_id in ('${A}','${S}','${V}','${E}');
  insert into public.user_roles(user_id, role) values ('${A}','admin'),('${S}','viewer'),('${V}','viewer'),('${E}','editor');
  insert into public.security_viewers(user_id, granted_by) values ('${S}','${A}');
  insert into public.feature_flags(key, enabled, audience) values ('dependency_monitoring', true, 'everyone')
    on conflict (key) do update set enabled = true, audience = 'everyone'`;
const svc = `set local role service_role; select set_config('request.jwt.claims', '{"role":"service_role"}', true)`;
const as = (id: string) =>
  `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated","aal":"aal2"}', true)`;
const anon = `set local role anon; select set_config('request.jwt.claims', '{"role":"anon"}', true)`;
const report = (run: number, sev = "high", nonce = `nonce-${run}-aaaaaaaaaaaaaaaaaaaa`) =>
  `select public.dependency_scan_ingest('${JSON.stringify({
    schema: 1,
    repository: "e20etools/technology-radar-live",
    workflow: "Dependency scan",
    run_id: run,
    run_attempt: 1,
    sha: "a".repeat(40),
    event: "schedule",
    scan_status: "complete",
    incomplete_reasons: [],
    findings: [
      {
        package: "evil-parse",
        version: "0.9.1",
        advisory_id: "GHSA-2222-3333-4444",
        severity: sev,
        exposure: "production",
        patched: "0.9.5",
      },
    ],
  })}'::jsonb, '${nonce}', now())`;
const notices = `select 'notices=' || count(*) from public.notifications where dedupe_key like 'dep:%'`;

describe("dependency monitoring", () => {
  test("anon/authenticated cannot ingest or read tables", async () => {
    for (const who of [anon, as(A)]) {
      expect((await run(`${setup}; ${who}; ${report(1)}`)).ok).toBe(false);
      expect(
        (await run(`${setup}; ${who}; select count(*) from public.dependency_advisories`)).ok,
      ).toBe(false);
    }
  });
  test("service ingests; notices stay OFF by default (hold)", async () => {
    const r = await run(`${setup}; ${svc}; ${report(1)}; reset role; ${notices}`);
    expect(r.ok).toBe(true);
    expect(r.out).toContain("notices=0");
  });
  test("replayed nonce and replayed run are rejected", async () => {
    expect(
      (
        await run(
          `${setup}; ${svc}; ${report(1)}; ${report(2, "high", "nonce-1-aaaaaaaaaaaaaaaaaaaa")}`,
        )
      ).out,
    ).toContain("replay");
    expect(
      (
        await run(
          `${setup}; ${svc}; ${report(1)}; ${report(1, "high", "other-nonce-bbbbbbbbbbbbbbbb")}`,
        )
      ).out,
    ).toContain("replay");
  });
  test("stale request rejected", async () => {
    const r = await run(
      `${setup}; ${svc}; ${report(1).replace("now())", "now() - interval '1 hour')")}`,
    );
    expect(r.out).toContain("stale_request");
  });
  test("unchanged advisory dedups; enabled notices reach active admins only, once", async () => {
    const r =
      await run(`${setup}; update public.dependency_monitor_settings set notices_enabled = true;
      ${svc}; ${report(1)}; ${report(2)}; ${report(3)}; reset role;
      select 'adv=' || count(*) from public.dependency_advisories;
      ${notices};
      select 'nonadmin=' || count(*) from public.notifications n where dedupe_key like 'dep:%'
        and not exists (select 1 from public.user_roles r where r.user_id = n.user_id and r.role = 'admin');
      select 'testadmin=' || count(*) from public.notifications where dedupe_key like 'dep:%' and user_id = '${A}';
      select 'others=' || count(*) from public.notifications where dedupe_key like 'dep:%' and user_id in ('${S}','${V}','${E}')`);
    expect(r.ok).toBe(true);
    expect(r.out).toContain("adv=1");
    expect(r.out).toMatch(/notices=[1-9]/);
    expect(r.out).toContain("nonadmin=0");
    expect(r.out).toContain("testadmin=1"); // once, despite three reports
    expect(r.out).toContain("others=0");
  });
  test("moderate findings never notify", async () => {
    const r =
      await run(`${setup}; update public.dependency_monitor_settings set notices_enabled = true;
      ${svc}; ${report(1, "moderate")}; reset role; ${notices}`);
    expect(r.out).toContain("notices=0");
  });
  test("disabled feature suppresses notices even if setting on", async () => {
    const r =
      await run(`${setup}; update public.dependency_monitor_settings set notices_enabled = true;
      update public.feature_flags set enabled = false where key = 'dependency_monitoring';
      ${svc}; ${report(1)}; reset role; ${notices}`);
    expect(r.out).toContain("notices=0");
  });
  test("summary: admin + security viewer read; plain viewer/editor/anon refused", async () => {
    const ok = await run(
      `${setup}; ${svc}; ${report(1)}; reset role; ${as(A)}; select public.dependency_monitor_summary() is not null; reset role; ${as(S)}; select public.dependency_monitor_summary() is not null`,
    );
    expect(ok.ok).toBe(true);
    for (const who of [as(V), as(E), anon])
      expect((await run(`${setup}; ${who}; select public.dependency_monitor_summary()`)).ok).toBe(
        false,
      );
  });
  test("oversized finding list rejected", async () => {
    const many = Array.from({ length: 501 }, () => ({
      package: "x",
      version: "1",
      advisory_id: "NPM-1",
      severity: "low",
      exposure: "development",
      patched: null,
    }));
    const r = await run(
      `${setup}; ${svc}; select public.dependency_scan_ingest('${JSON.stringify({ findings: many })}'::jsonb, 'nonce-big-aaaaaaaaaaaaaaaaaa', now())`,
    );
    expect(r.out).toContain("too_many_findings");
  });
});
