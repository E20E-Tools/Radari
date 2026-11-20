import { expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

if (!isDisposableDatabase(process.env)) throw Error("R04 concurrency requires isolated PostgreSQL");
const user = "d4000000-0000-4000-8000-000000000002";
let sequence = 0;
function sql(database: string, text: string) {
  const result = Bun.spawnSync(["psql", "-X", "-v", "ON_ERROR_STOP=1", "-At", "-c", text], {
    env: { ...process.env, PGDATABASE: database },
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode !== 0) throw Error(result.stderr.toString());
  return result.stdout.toString().trim();
}
function fixture() {
  const database = `r04_race_${++sequence}`;
  sql("template1", `CREATE DATABASE ${database} TEMPLATE postgres;`);
  sql(
    database,
    `INSERT INTO public.radar_config(key,value) VALUES('settings','{"signupMode":"open"}') ON CONFLICT(key) DO UPDATE SET value=excluded.value; INSERT INTO auth.users(id,email,email_confirmed_at) VALUES('${user}','race@r04.invalid',NULL);`,
  );
  return database;
}
async function overlap(database: string, firstSql: string, secondSql: string) {
  const secondName = `r04_second_${sequence}`;
  const first = Bun.spawn(["psql", "-X", "-v", "ON_ERROR_STOP=1", "-At"], {
    env: { ...process.env, PGDATABASE: database },
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  const reader = first.stdout.getReader();
  let output = "";
  let second: ReturnType<typeof Bun.spawn> | undefined;
  try {
    first.stdin.write(`BEGIN; SET LOCAL statement_timeout='8s'; ${firstSql} SELECT 'R04_READY';\n`);
    await Promise.race([
      (async () => {
        while (!output.includes("R04_READY")) {
          const chunk = await reader.read();
          if (chunk.done) throw Error("missing barrier");
          output += new TextDecoder().decode(chunk.value);
        }
      })(),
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
      if (
        sql(
          database,
          `SELECT wait_event_type='Lock' FROM pg_stat_activity WHERE application_name='${secondName}'`,
        ) === "t"
      ) {
        blocked = true;
        break;
      }
      await Bun.sleep(25);
    }
    expect(blocked).toBe(true);
    first.stdin.write("COMMIT;\n\\q\n");
    first.stdin.end();
    while (!(await reader.read()).done) {
      /* drain */
    }
    expect(await first.exited).toBe(0);
    expect(await new Response(first.stderr).text()).toBe("");
    const error = await new Response(second.stderr).text();
    await new Response(second.stdout).text();
    expect(await second.exited).toBe(0);
    expect(error).toBe("");
  } finally {
    first.kill();
    second?.kill();
    reader.releaseLock();
  }
}
const confirm = `UPDATE auth.users SET email_confirmed_at=now() WHERE id='${user}';`;
test("R04 overlapping confirmations create one role and one receipt", async () => {
  const db = fixture();
  await overlap(db, confirm, confirm);
  expect(sql(db, `SELECT count(*) FROM public.user_roles WHERE user_id='${user}'`)).toBe("1");
  expect(
    sql(db, `SELECT count(*) FROM public.signup_confirmation_receipts WHERE user_id='${user}'`),
  ).toBe("1");
}, 20000);
test("R04 confirmation waits for policy change and uses committed invitation-only policy", async () => {
  const db = fixture();
  await overlap(
    db,
    "UPDATE public.radar_config SET value='{\"signupMode\":\"invite_only\"}' WHERE key='settings';",
    confirm,
  );
  expect(sql(db, `SELECT count(*) FROM public.user_roles WHERE user_id='${user}'`)).toBe("0");
  expect(sql(db, `SELECT email_confirmed_at IS NOT NULL FROM auth.users WHERE id='${user}'`)).toBe(
    "t",
  );
}, 20000);
test("R04 policy writer waits for confirmation's locked policy decision", async () => {
  const db = fixture();
  await overlap(
    db,
    confirm,
    "UPDATE public.radar_config SET value='{\"signupMode\":\"invite_only\"}' WHERE key='settings';",
  );
  expect(sql(db, `SELECT role FROM public.user_roles WHERE user_id='${user}'`)).toBe("viewer");
  expect(sql(db, "SELECT value->>'signupMode' FROM public.radar_config WHERE key='settings'")).toBe(
    "invite_only",
  );
}, 20000);
