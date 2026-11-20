import { describe, expect, test } from "bun:test";

const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);
async function sql(q: string, commit = false) {
  if (!isolated) throw new Error("Disposable database required");
  const p = Bun.spawn(
    ["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", commit ? q : `begin; ${q}; rollback;`],
    { stdout: "pipe", stderr: "pipe" },
  );
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { ok: code === 0, out: out + err };
}
const lines = (o: string) =>
  o
    .trim()
    .split("\n")
    .filter(
      (l) => !["BEGIN", "ROLLBACK", "UPDATE 1", "INSERT 0 1", "SET", "RESET", ""].includes(l),
    );
const S = "00000000-0000-0000-0000-000000000000";
const service =
  "set local role service_role; select set_config('request.jwt.claims','{\"role\":\"service_role\"}',true)";
// Price 1 USD / 1M input, 10 USD / 1M output; output cap 1000 tokens; limit 0.05 USD.
// Admission hold for 300 chars: (100*1 + 1000*10)/1e6 = 0.0101 USD.
const setup = `
  insert into public.ai_budget_settings(id,org_monthly_usd,max_output_tokens,org_concurrent,user_concurrent,org_daily,org_monthly)
    values(1,0.05,1000,200,10,1000,1000) on conflict(id) do update set org_monthly_usd=0.05,max_output_tokens=1000,org_concurrent=200,user_concurrent=10,org_daily=1000,org_monthly=1000,breaker_open_until=null;
  insert into public.feature_flags(key,enabled) values('ai',true) on conflict(key) do update set enabled=true;
  insert into public.ai_provider_settings(id,model) values(1,'priced/model') on conflict(id) do update set model='priced/model';
  insert into public.ai_model_prices(model,input_usd_per_mtok,output_usd_per_mtok) values('priced/model',1,10);
  delete from public.ai_usage`;
const month = () => new Date().toISOString().slice(0, 7);
const begin = (n: number) =>
  `select public.ai_begin_budget_core('${S}','assistant','cron-c-en-${month()}-${n}',300)`;
// A scheduled (cron) admission. The cron key is exact — one per month per audience/direction —
// and a refusal stores no row, so refused cases may reuse the same key.
const sbegin = (model: string | null) =>
  `select public.ai_begin_scheduled('cron-c-en-${month()}',300,${model ? `'${model}'` : "null"})`;

describe.skipIf(!isolated)("AI cost holds on disposable database", () => {
  test("admission places the worst-case hold at the model price", async () => {
    const r = await sql(
      `${setup}; ${service}; select (${begin(1)})->>'hold_usd'; select cost_hold_usd, price_out_per_mtok from public.ai_usage`,
    );
    expect(r.out).not.toContain("ERROR");
    expect(lines(r.out).slice(-2)).toEqual(["0.010100", "0.010100|10.000000"]);
  });

  test("holds block admission past the dollar limit (4 fit, 5th refused)", async () => {
    const r = await sql(
      `${setup}; ${service}; ${[1, 2, 3, 4, 5].map((n) => `select coalesce((${begin(n)})->>'code','ok')`).join("; ")}`,
    );
    expect(r.out).not.toContain("ERROR");
    expect(lines(r.out).slice(-5)).toEqual(["ok", "ok", "ok", "ok", "org_spend_limit"]);
  });

  test("settle records actual cost, releases the hold and frees room", async () => {
    const r = await sql(`${setup}; ${service};
      ${[1, 2, 3, 4].map((n) => `${begin(n)}`).join("; ")};
      select public.ai_finish((select id from public.ai_usage order by started_at, request_key limit 1),'ok',1,40,200,100,null,null,false);
      select cost_usd, cost_hold_usd, status from public.ai_usage where status<>'running';
      select coalesce((${begin(5)})->>'code','ok')`);
    expect(r.out).not.toContain("ERROR");
    // (200*1 + 100*10)/1e6 = 0.0012 settled; hold released, so a fifth admission fits.
    expect(
      lines(r.out)
        .filter((l) => !l.startsWith("{"))
        .slice(-2),
    ).toEqual(["0.001200|0.000000|ok", "ok"]);
  });

  test("provider-reported cost wins; missing usage settles at the flagged estimate", async () => {
    const r = await sql(`${setup}; ${service}; ${begin(1)}; ${begin(2)};
      select public.ai_finish((select id from public.ai_usage where request_key like '%-1'),'ok',1,0,10,10,0.0042,null,false);
      select public.ai_finish((select id from public.ai_usage where request_key like '%-2'),'error',1,400,null,null,null,'network',false);
      select request_key like '%-1', cost_usd, tokens_estimated, cost_hold_usd from public.ai_usage order by request_key`);
    expect(r.out).not.toContain("ERROR");
    // estimate: 300/4=75 in, 400/4=100 out → (75 + 1000)/1e6 = 0.001075
    expect(
      lines(r.out)
        .filter((l) => !l.startsWith("{"))
        .slice(-2),
    ).toEqual(["t|0.004200|f|0.000000", "f|0.001075|t|0.000000"]);
  });

  test("abandoned holds are released by the next admission", async () => {
    const r = await sql(`${setup}; ${service};
      ${[1, 2, 3, 4].map((n) => `${begin(n)}`).join("; ")};
      update public.ai_usage set started_at = now() - interval '1 hour';
      select coalesce((${begin(5)})->>'code','ok');
      select count(*) from public.ai_usage where error_code='abandoned' and cost_hold_usd=0`);
    expect(r.out).not.toContain("ERROR");
    expect(lines(r.out).slice(-2)).toEqual(["ok", "4"]);
  });

  test("a batch raises its one hold; refused when the raise would cross the limit", async () => {
    const r = await sql(`${setup}; ${service}; ${begin(1)};
      select (public.ai_hold_raise((select id from public.ai_usage),900,3))->>'hold_usd';
      select (public.ai_hold_raise((select id from public.ai_usage),900,10))->>'code';
      select count(*), max(cost_hold_usd) from public.ai_usage`);
    expect(r.out).not.toContain("ERROR");
    // 3 calls: (300*1 + 3000*10)/1e6 = 0.0303; 10 calls = 0.1003 > 0.05 → refused, hold unchanged.
    expect(
      lines(r.out)
        .filter((l) => !l.startsWith("{"))
        .slice(-3),
    ).toEqual(["0.030300", "org_spend_limit", "1|0.030300"]);
  });

  test("unpriced model WITH a dollar limit is refused, named, and counted (fail closed)", async () => {
    const r = await sql(
      `${setup}; delete from public.ai_model_prices; ${service}; select (${begin(1)})->>'code'; select (${begin(2)})->>'model'; reset role; select count(*) from public.ai_usage; select hits from public.ai_usage_blocked where day=current_date and code='model_unpriced'`,
    );
    expect(r.out).not.toContain("ERROR");
    expect(lines(r.out).slice(-4)).toEqual(["model_unpriced", "priced/model", "0", "2"]);
  });

  test("unpriced model WITHOUT a dollar limit runs; cost stays unrecorded, never 0", async () => {
    const r =
      await sql(`${setup}; delete from public.ai_model_prices; update public.ai_budget_settings set org_monthly_usd=0 where id=1; ${service};
      select (${begin(1)})->>'priced';
      select public.ai_finish((select id from public.ai_usage limit 1),'ok',1,40,200,100,null,null,false);
      reset role; select coalesce(cost_usd::text,'null')||'|'||cost_hold_usd||'|'||model from public.ai_usage`);
    expect(r.out).not.toContain("ERROR");
    expect(
      lines(r.out)
        .filter((l) => !l.startsWith("{"))
        .slice(-2),
    ).toEqual(["false", "null|0.000000|priced/model"]);
  });

  test("raising an unpriced run's hold is refused once a dollar limit is on", async () => {
    const r =
      await sql(`${setup}; delete from public.ai_model_prices; update public.ai_budget_settings set org_monthly_usd=0 where id=1; ${service};
      ${begin(1)}; reset role; update public.ai_budget_settings set org_monthly_usd=0.05 where id=1; ${service};
      select public.ai_hold_raise((select id from public.ai_usage limit 1),300,3)->>'code'`);
    expect(r.out).not.toContain("ERROR");
    expect(lines(r.out).at(-1)).toBe("model_unpriced");
  });

  test("advice hold and settlement are priced by the model actually called", async () => {
    // Configured model is unpriced; the called model is priced 2 / 20 USD per 1M.
    const r =
      await sql(`${setup}; update public.ai_provider_settings set model='unpriced/config' where id=1;
      insert into public.ai_model_prices values('called/model',2,20);
      ${service};
      select (public.ai_begin_budget_core('${S}','classify','advice-req-0001',300,'called/model'))->>'hold_usd';
      select public.ai_finish((select id from public.ai_usage limit 1),'ok',1,40,1000,100,null,null,false);
      reset role; select model||'|'||price_out_per_mtok||'|'||cost_usd from public.ai_usage`);
    expect(r.out).not.toContain("ERROR");
    // hold (100*2 + 1000*20)/1e6 = 0.0202; cost (1000*2 + 100*20)/1e6 = 0.004
    expect(
      lines(r.out)
        .filter((l) => !l.startsWith("{"))
        .slice(-2),
    ).toEqual(["0.020200", "called/model|20.000000|0.004000"]);
  });

  test("the scheduled job's hold is priced on the model it names, not the configured one", async () => {
    // Configured model is priced 1/10 (admission hold 0.0101); the model the job names is
    // priced 2/20, so only a hold computed from the named model can be 0.0202.
    const r = await sql(`${setup};
      insert into public.ai_model_prices values('called/model',2,20);
      ${service}; ${sbegin("called/model")};
      reset role; select model||'|'||cost_hold_usd from public.ai_usage`);
    expect(r.out).not.toContain("ERROR");
    expect(lines(r.out).at(-1)).toBe("called/model|0.020200");
  });

  test("a scheduled run naming an unpriced model is refused and names that model", async () => {
    // The configured model IS priced here, so only the named model can explain the refusal.
    const r = await sql(`${setup}; ${service};
      select (${sbegin("missing/model")})->>'code';
      select (${sbegin("missing/model")})->>'model';
      reset role; select count(*) from public.ai_usage`);
    expect(r.out).not.toContain("ERROR");
    expect(lines(r.out).slice(-3)).toEqual(["model_unpriced", "missing/model", "0"]);
  });

  test("a scheduled run with no model named still prices on the configured model", async () => {
    const r = await sql(`${setup}; ${service}; ${sbegin(null)};
      reset role; select model from public.ai_usage`);
    expect(r.out).not.toContain("ERROR");
    expect(lines(r.out).at(-1)).toBe("priced/model");
  });

  for (const role of ["anon", "authenticated"])
    test(`${role} cannot call the scheduled start, with or without a model`, async () => {
      for (const q of [
        `select public.ai_begin_scheduled('cron-c-en-${month()}',300)`,
        `select public.ai_begin_scheduled('cron-c-en-${month()}',300,'x/y')`,
      ]) {
        const r = await sql(`${setup}; set local role ${role}; ${q}`);
        expect(r.ok).toBe(false);
        expect(r.out).toContain("permission denied");
      }
    });

  test("unpriced-model list is admin-only", async () => {
    const r = await sql(
      `${setup}; set local role authenticated; select set_config('request.jwt.claims','{"sub":"${S}","role":"authenticated"}',true); select * from public.ai_unpriced_models(array['x'])`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("Admins only");
    const anon = await sql(
      `set local role anon; select * from public.ai_unpriced_models(array['x'])`,
    );
    expect(anon.out).toContain("permission denied");
  });

  for (const role of ["anon", "authenticated"])
    test(`${role} cannot call hold functions or edit prices`, async () => {
      for (const q of [
        `select public.ai_hold_raise('${S}',1,1)`,
        `select public.ai_committed_spend(null)`,
        `select public.ai_hold_cost(1,1,1,1,1)`,
        `insert into public.ai_model_prices values('x',0,0)`,
        `update public.ai_usage set cost_hold_usd=0`,
      ]) {
        const r = await sql(`${setup}; set local role ${role}; ${q}`);
        expect(r.ok).toBe(false);
        expect(r.out).toContain("permission denied");
      }
    });

  test("concurrent admissions cannot exceed the dollar limit", async () => {
    // Remember which singleton rows existed so the committed setup never leaks into later files.
    const before = lines(
      (
        await sql(
          `select (select count(*) from public.ai_budget_settings where id=1)||','||(select count(*) from public.ai_provider_settings where id=1)||','||(select count(*) from public.feature_flags where key='ai')`,
          true,
        )
      ).out,
    )
      .at(-1)!
      .split(",");
    await sql(setup, true);
    const tries = Array.from({ length: 12 }, (_, i) =>
      sql(`set role service_role; select (${begin(100 + i)})->>'ok'`, true),
    );
    const res = await Promise.all(tries);
    const admitted = res.filter((r) => lines(r.out).at(-1) === "true").length;
    const spend = await sql(`select public.ai_committed_spend(null)`, true);
    await sql(
      [
        "delete from public.ai_usage; delete from public.ai_model_prices; delete from public.ai_usage_blocked",
        before[0] === "0" ? "delete from public.ai_budget_settings where id=1" : "",
        before[1] === "0" ? "delete from public.ai_provider_settings where id=1" : "",
        before[2] === "0" ? "delete from public.feature_flags where key='ai'" : "",
      ]
        .filter(Boolean)
        .join("; "),
      true,
    );
    expect(admitted).toBe(4);
    expect(Number(lines(spend.out).at(-1))).toBeLessThanOrEqual(0.05);
  });
  test("pre-provider exit with explicit zeros records no spend; NULL counts would estimate spend", async () => {
    const fin = (args: string) =>
      `select public.ai_finish_observed((select id from public.ai_usage where status='running' order by started_at limit 1),'cancelled',5,${args},'{}',%CALLS%)`;
    const r = await sql(
      `${setup}; ${service}; ${begin(1)}; ${begin(2)};
       ${fin("0,0,0,0::numeric,'hold_refused:x',false").replace("%CALLS%", "0")};
       ${fin("0,null,null,null,'network',false").replace("%CALLS%", "1")};
       select tokens_in, tokens_out, cost_usd, cost_basis, call_count, tokens_estimated, cost_hold_usd from public.ai_usage order by error_code`,
    );
    expect(r.out).not.toContain("ERROR");
    // hold_refused (known zero) vs network (provider possibly reached: estimated from input_chars).
    expect(lines(r.out).slice(-2)).toEqual([
      "0|0|0.000000|actual|0|f|0.000000",
      "75|0|0.000075|estimated|1|t|0.000000",
    ]);
  });
});
