import { expect, test, describe } from "bun:test";
const isolated =
  process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB &&
  !!process.env.RADAR_DISPOSABLE_DB?.startsWith("/tmp/radar-db-");
const viewer = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const seed = `insert into auth.users(id,email,aud,role,instance_id) values('${viewer}','trends@fixture.invalid','authenticated','authenticated','00000000-0000-0000-0000-000000000000');update public.user_roles set role='viewer' where user_id='${viewer}';
insert into public.feature_flags(key,enabled,audience) values('ai',true,'everyone'),('trends',true,'everyone'),('ai_trends',true,'everyone') on conflict(key) do update set enabled=true,audience='everyone';`;
const week = "date_trunc('week',now() at time zone 'UTC')::date";
const claim = `select public.ai_trends_claim('trends-fixture-key',false,${week})`;
async function run(sql: string) {
  if (!isolated) throw new Error("Disposable database required");
  const p = Bun.spawn(
    ["psql", "-v", "ON_ERROR_STOP=1", "-qAt", "-c", `begin;${seed}${sql};rollback;`],
    { stdout: "pipe", stderr: "pipe" },
  );
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { ok: code === 0, out: out + err };
}
describe.skipIf(!isolated)("AI trends isolated candidate", () => {
  test("synthetic browser history and AI refresh acceptance", async () => {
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
          ready = (await fetch(`${env.E2E_APP_URL}/auth`, { signal: AbortSignal.timeout(3000) }))
            .ok;
        } catch {
          /* local startup only */
        }
        if (ready) break;
        await Bun.sleep(1000);
      }
      expect(ready).toBe(true);
      const p = Bun.spawn(["python3", "scripts/history-trends-browser.py"], {
        env,
        stdout: "pipe",
        stderr: "pipe",
      });
      const [out, err, code] = await Promise.all([
        new Response(p.stdout).text(),
        new Response(p.stderr).text(),
        p.exited,
      ]);
      console.log(out + err);
      expect(code).toBe(0);
      expect(out).toContain("History/trends browser passed");
      const acceptance = Bun.spawn(["python3", "scripts/move-oversight-browser.py"], {
        env,
        stdout: "pipe",
        stderr: "pipe",
      });
      const [acceptOut, acceptErr, acceptCode] = await Promise.all([
        new Response(acceptance.stdout).text(),
        new Response(acceptance.stderr).text(),
        acceptance.exited,
      ]);
      console.log(acceptOut + acceptErr);
      expect(acceptCode).toBe(0);
      expect(acceptOut).toContain("Move/oversight browser passed");
    } finally {
      server.kill();
      await server.exited;
    }
  }, 600000);
  test("weekly activation defaults off", async () => {
    const r = await run(
      `set local role service_role;select public.ai_trends_claim('cron-trends-en-'||${week}::text,true,${week})->>'code'`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("weekly_disabled");
  });
  test("weekly scheduler claims once, records success and refuses repeat delivery", async () => {
    const r =
      await run(`update public.ai_trends_state set weekly_enabled=true,updated_at=null,paused=null;
      set local role service_role;
      select public.ai_trends_claim('cron-trends-en-'||${week}::text,true,${week})->>'ok';
      select public.ai_trends_claim('cron-trends-en-'||${week}::text,true,${week})->>'code';
      select public.ai_trends_finish((select lease_token from public.ai_trends_state),' {"summary":"scheduled fixture","technologies":[]}'::jsonb,'fixture-model','fixture.invalid',null);
      select public.ai_trends_claim('cron-trends-en-'||${week}::text,true,${week})->>'code';
      select report->>'summary',updated_at is not null,lease_token is null from public.ai_trends_state`);
    expect(r.ok, r.out).toBe(true);
    expect(r.out).toContain("true\nbusy\nt\nfresh");
    expect(r.out).toContain("scheduled fixture|t|t");
  });
  test("one lease serializes manual refresh", async () => {
    const r = await run(
      `set local role service_role;${claim};select public.ai_trends_claim('trends-second-key',false,${week})->>'code'`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("busy");
  });
  test("expired claim cannot silently replay generation", async () => {
    const r = await run(
      `${claim};update public.ai_trends_state set lease_until=now()-interval '1 second';select public.ai_trends_claim('trends-second-key',false,${week})->>'code'`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("unknown_outcome");
  });
  test("viewer reads safe summary but cannot claim", async () => {
    const read = await run(
      `set local role authenticated;select set_config('request.jwt.claims','{"sub":"${viewer}","role":"authenticated"}',true);select public.ai_trends_read()->>'weeklyEnabled'`,
    );
    expect(read.ok).toBe(true);
    expect(read.out).toContain("false");
    const write = await run(`set local role authenticated;${claim}`);
    expect(write.ok).toBe(false);
    expect(write.out).toContain("permission denied");
  });
  test("anonymous cannot read or mutate", async () => {
    expect((await run(`set local role anon;select public.ai_trends_read()`)).ok).toBe(false);
    expect((await run(`set local role anon;${claim}`)).ok).toBe(false);
  });
  test("direct authenticated table writes are denied", async () => {
    expect(
      (
        await run(
          `set local role authenticated;update public.ai_trends_state set weekly_enabled=true`,
        )
      ).ok,
    ).toBe(false);
  });
  test("failure retains report and last successful timestamp", async () => {
    const r = await run(
      `update public.ai_trends_state set report='{"summary":"last good"}',updated_at='2026-10-01T12:00:00Z';${claim};select public.ai_trends_finish((select lease_token from public.ai_trends_state),null,null,null,'model_unpriced');select report->>'summary',updated_at='2026-10-01T12:00:00Z'::timestamptz,paused from public.ai_trends_state`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("last good|t|model_unpriced");
  });
  test("successful publish advances last update only with matching lease", async () => {
    const r = await run(
      `${claim};select public.ai_trends_finish((select lease_token from public.ai_trends_state),' {"summary":"new","technologies":[]}'::jsonb,'configured-model','api.groq.com',null);select updated_at is not null,report->>'summary',lease_token is null from public.ai_trends_state`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("t|new|t");
  });
  test("stale token cannot publish", async () => {
    const r = await run(
      `${claim};select public.ai_trends_finish(gen_random_uuid(),null,null,null,'failure')`,
    );
    expect(r.ok).toBe(true);
    expect(r.out.trim().split("\n").at(-1)).toBe("f");
  });
  test("reused manual request is deduplicated", async () => {
    const r = await run(
      `${claim};select public.ai_trends_finish((select lease_token from public.ai_trends_state),null,null,null,'invalid_response');${claim}`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("duplicate");
  });
  test("weekly fresh data skips inference for seven days", async () => {
    const r = await run(
      `update public.ai_trends_state set weekly_enabled=true,paused=null,updated_at=now()-interval '6 days';select public.ai_trends_claim('cron-trends-en-'||${week}::text,true,${week})->>'code'`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("fresh");
  });
  test("disabled service rejects direct claim", async () => {
    const r = await run(
      `update public.feature_flags set enabled=false where key='ai_trends';${claim}`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("feature_disabled");
  });
  test("scheduled budget refuses keys outside current week or without lease", async () => {
    const r = await run(
      `set local role service_role;select public.ai_begin_scheduled('cron-trends-en-2020-01-01',10,'m')->>'code';select public.ai_begin_scheduled('cron-trends-en-'||${week}::text,10,'m')->>'code'`,
    );
    expect(r.ok).toBe(true);
    expect(r.out.trim().split("\n").slice(-2)).toEqual(["bad_request", "bad_request"]);
  });
  for (const key of ["ai_trends", "trends", "ai"]) {
    test(`direct RPC respects ${key} admin-only audience`, async () => {
      const r = await run(
        `update public.feature_flags set audience='admins' where key='${key}';set local role authenticated;select set_config('request.jwt.claims','{"sub":"${viewer}","role":"authenticated"}',true);select public.ai_trends_read()`,
      );
      expect(r.ok).toBe(false);
      expect(r.out).toContain("feature_disabled");
    });
  }
  test("unknown settlement blocks a different manual request", async () => {
    const r = await run(
      `${claim};select public.ai_trends_finish((select lease_token from public.ai_trends_state),null,null,null,'unknown_outcome');select public.ai_trends_claim('trends-new-attempt',false,${week})->>'code'`,
    );
    expect(r.ok).toBe(true);
    expect(r.out.trim().split("\n").at(-1)).toBe("unknown_outcome");
  });
  test("weekly admission preserves unpriced model spend protection", async () => {
    const r =
      await run(`insert into public.ai_budget_settings(id,org_monthly_usd,max_output_tokens) values(1,1,1000) on conflict(id) do update set org_monthly_usd=1,breaker_open_until=null;
update public.ai_trends_state set weekly_enabled=true,updated_at=null,paused=null,lease_token=null;select public.ai_trends_claim('cron-trends-en-'||${week}::text,true,${week});set local role service_role;select set_config('request.jwt.claims','{"role":"service_role"}',true);select public.ai_begin_scheduled('cron-trends-en-'||${week}::text,10,'unpriced/trends')->>'code'`);
    expect(r.ok).toBe(true);
    expect(r.out).toContain("model_unpriced");
  });
  test("both monthly overloads retain their key validation", async () => {
    const r = await run(
      `set local role service_role;select public.ai_begin_scheduled('cron-c-en-2000-01',10,'m')->>'code';select public.ai_begin_scheduled('cron-c-en-2000-01',10)->>'code'`,
    );
    expect(r.ok).toBe(true);
    expect(r.out.trim().split("\n")).toEqual(["bad_request", "bad_request"]);
  });
});
