import { expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

if (!isDisposableDatabase(process.env))
  throw Error("R03 concurrency requires a disposable database");
const ids = [1, 2, 3, 4, 5].map((n) => `b3000000-0000-4000-8000-${String(n).padStart(12, "0")}`);
const [actor, target, approver, operator, reviewer] = ids;
const request = "b3000000-0000-4000-8000-000000000100";
let sequence = 0;
function sql(database: string, text: string) {
  const p = Bun.spawnSync(["psql", "-X", "-v", "ON_ERROR_STOP=1", "-At", "-c", text], {
    env: { ...process.env, PGDATABASE: database },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { ok: p.exitCode === 0, text: p.stdout.toString() + p.stderr.toString() };
}
function fixture() {
  const name = `r03_race_${++sequence}`;
  // Each case gets its own real DB cloned from the pristine rehearsal. No row cleanup/deletion.
  expect(sql("template1", `CREATE DATABASE ${name} TEMPLATE postgres;`).ok).toBe(true);
  const setup = sql(
    name,
    `
    INSERT INTO auth.users(id,email) VALUES ${ids.map((id, i) => `('${id}','race${i}@r03.invalid')`).join(",")};
    UPDATE public.user_roles SET role='admin' WHERE user_id IN (${ids.map((id) => `'${id}'`).join(",")});
    INSERT INTO public.admin_credential_requests(id,target_user,requested_by,action,new_email)
      VALUES('${request}','${target}','${actor}','email','terminal@r03.invalid');
    UPDATE public.admin_identity_rollout SET execution_enabled=true WHERE id;
    SELECT public.admin_identity_claim('${request}','${approver}','credential');
  `,
  );
  expect(setup.ok).toBe(true);
  return name;
}
const authorize = `SELECT public.admin_identity_authorize(request_id,token,'${approver}','${target}','email','terminal@r03.invalid') FROM public.admin_identity_executions;`;
const finish = `SELECT public.admin_identity_finish(request_id,token,false,'apply_failed') FROM public.admin_identity_executions;`;
const reconcile = (outcome: string) =>
  `SELECT public.admin_identity_reconcile(request_id,token,'${operator}','${reviewer}','incident:isolated:race','${outcome}',true) FROM public.admin_identity_executions;`;

async function orderedRace(database: string, firstSql: string, secondSql: string) {
  const firstName = `r03_first_${sequence}`,
    secondName = `r03_second_${sequence}`;
  const first = Bun.spawn(["psql", "-X", "-v", "ON_ERROR_STOP=1", "-At"], {
    env: { ...process.env, PGDATABASE: database, PGAPPNAME: firstName },
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  const reader = first.stdout.getReader();
  let output = "";
  first.stdin.write(`BEGIN; SET LOCAL statement_timeout='8s'; ${firstSql} SELECT 'R03_READY';\n`);
  const ready = async () => {
    while (!output.includes("R03_READY")) {
      const chunk = await reader.read();
      if (chunk.done) throw Error("first transaction did not reach barrier");
      output += new TextDecoder().decode(chunk.value);
    }
  };
  let second: ReturnType<typeof Bun.spawn> | undefined;
  try {
    await Promise.race([
      ready(),
      Bun.sleep(8000).then(() => {
        throw Error("barrier timeout");
      }),
    ]);
    second = Bun.spawn(
      [
        "psql",
        "-X",
        "-v",
        "ON_ERROR_STOP=1",
        "-At",
        "-c",
        `SET statement_timeout='8s'; ${secondSql}`,
      ],
      {
        env: { ...process.env, PGDATABASE: database, PGAPPNAME: secondName },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    let blocked = false;
    for (let i = 0; i < 80; i++) {
      const state = sql(
        database,
        `SELECT wait_event_type='Lock' FROM pg_stat_activity WHERE application_name='${secondName}';`,
      );
      if (state.text.trim() === "t") {
        blocked = true;
        break;
      }
      await Bun.sleep(25);
    }
    expect(blocked).toBe(true); // Verify real overlap, not scheduling luck or a sequential test.
    first.stdin.write("COMMIT;\n\\q\n");
    first.stdin.end();
    while (!(await reader.read()).done) {
      /* drain fixture output without logging tokens */
    }
    const firstError = await new Response(first.stderr).text();
    expect(await first.exited).toBe(0);
    expect(firstError).toBe("");
    const code = await second.exited;
    const text =
      (await new Response(second.stdout).text()) + (await new Response(second.stderr).text());
    return { code, text };
  } finally {
    first.kill();
    second?.kill();
    reader.releaseLock();
  }
}

test("R03 overlapping workers cannot dispatch the same attempt twice", async () => {
  const db = fixture();
  const result = await orderedRace(db, authorize, authorize);
  expect(result.code).not.toBe(0);
  expect(result.text).toContain("already_dispatched");
  expect(
    sql(db, "SELECT dispatched_at IS NOT NULL FROM public.admin_identity_executions;").text.trim(),
  ).toBe("t");
}, 20000);

test("R03 dispatched failure cannot rotate a token for a possible late worker", async () => {
  const db = fixture();
  const result = await orderedRace(db, authorize, finish);
  expect(result.code).toBe(0);
  const retry = sql(
    db,
    `SELECT public.admin_identity_claim('${request}','${approver}','credential',true);`,
  );
  expect(retry.ok).toBe(false);
  expect(retry.text).toContain("reconciliation_required");
  expect(
    sql(
      db,
      "SELECT state,failure_code,attempts FROM public.admin_identity_executions;",
    ).text.trim(),
  ).toBe("failed|uncertain|1");
}, 20000);

test("R03 hold fences a worker waiting to authorize and prevents late finish", async () => {
  const db = fixture();
  const result = await orderedRace(db, reconcile("hold"), authorize);
  expect(result.code).not.toBe(0);
  expect(result.text).toContain("reconciliation_required");
  const late = sql(db, finish);
  expect(late.ok).toBe(false);
  expect(late.text).toContain("reconciliation_required");
  expect(
    sql(
      db,
      "SELECT state,reconciliation_hold,dispatched_at IS NULL FROM public.admin_identity_executions;",
    ).text.trim(),
  ).toBe("applying|t|t");
}, 20000);

test("R03 completed reconciliation fences queued authorization", async () => {
  const db = fixture();
  expect(
    sql(db, `UPDATE auth.users SET email='terminal@r03.invalid' WHERE id='${target}';`).ok,
  ).toBe(true);
  const result = await orderedRace(db, reconcile("completed"), authorize);
  expect(result.code).not.toBe(0);
  expect(result.text).toContain("invalid_claim");
  expect(sql(db, "SELECT state FROM public.admin_identity_executions;").text.trim()).toBe(
    "completed",
  );
}, 20000);

test("R03 rollout transition waits for claim lock and rejects outstanding work", async () => {
  const db = fixture();
  const result = await orderedRace(
    db,
    authorize,
    "UPDATE public.admin_identity_rollout SET execution_enabled=false WHERE id;",
  );
  expect(result.code).not.toBe(0);
  expect(result.text).toContain("execution_busy");
  expect(sql(db, "SELECT execution_enabled FROM public.admin_identity_rollout;").text.trim()).toBe(
    "t",
  );
}, 20000);

test("R03 retry rotation invalidates a worker queued with the original token", async () => {
  const db = fixture();
  const old = sql(db, "SELECT token FROM public.admin_identity_executions;").text.trim();
  expect(sql(db, finish).ok).toBe(true); // Never dispatched: definite pre-Auth failure only.
  const retry = `SELECT public.admin_identity_claim('${request}','${approver}','credential',true);`;
  const stale = `SELECT public.admin_identity_authorize('${request}','${old}','${approver}','${target}','email','terminal@r03.invalid');`;
  const result = await orderedRace(db, retry, stale);
  expect(result.code).not.toBe(0);
  expect(result.text).toContain("invalid_claim");
  expect(
    sql(
      db,
      "SELECT attempts,dispatched_at IS NULL FROM public.admin_identity_executions;",
    ).text.trim(),
  ).toBe("2|t");
}, 20000);

test("R03 role changes wait for dispatch lock and cannot bypass the reservation", async () => {
  const db = fixture();
  const result = await orderedRace(
    db,
    authorize,
    `SELECT set_config('request.jwt.claims','{"sub":"${operator}","role":"authenticated"}',false); SELECT public.set_user_role('${reviewer}','editor');`,
  );
  expect(result.code).not.toBe(0);
  expect(result.text).toContain("approval_required");
  expect(
    sql(db, `SELECT role FROM public.user_roles WHERE user_id='${reviewer}';`).text.trim(),
  ).toBe("admin");
}, 20000);
