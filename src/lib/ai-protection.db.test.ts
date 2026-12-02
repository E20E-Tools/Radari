import { expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

if (!isDisposableDatabase(process.env)) throw new Error("disposable_database_required");
const user = "a1900000-0000-4000-8000-000000000001";
const setup = `insert into auth.users(id,email) values('${user}','ai-protection@local.invalid');
  update public.user_roles set role='viewer' where user_id='${user}';
  insert into public.feature_flags(key,enabled) values('ai',true) on conflict(key) do update set enabled=true;`;
async function run(body: string): Promise<string> {
  const p = Bun.spawn(
    ["psql", "-v", "ON_ERROR_STOP=1", "-qAt", "-c", `begin; ${setup} ${body}; rollback;`],
    { stdout: "pipe", stderr: "pipe" },
  );
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  if (code !== 0) throw new Error(err);
  return out.trim();
}
const record = (code: string, confidence = "high") =>
  `public.ai_security_record('${user}','${code}','${confidence}')`;

test("five scope violations block for 15 minutes and expiry is enforced", async () => {
  const out =
    await run(`do $$ begin for i in 1..4 loop perform ${record("off_topic")}; end loop; end $$;
    select ${record("off_topic")}->>'code'; select ${record("unsafe_request")}->>'retry_after';
    select blocked_until > now()+interval '895 seconds' from public.ai_account_blocks where user_id='${user}';
    update public.ai_account_blocks set blocked_until=now()-interval '1 second' where user_id='${user}';
    delete from public.ai_security_events where user_id='${user}'; select ${record("off_topic")}->>'code'`);
  expect(out.split(/\r?\n/)).toEqual(["temporarily_blocked", "900", "t", "off_topic"]);
});
test("ten repeated burst denials temporarily block AI", async () => {
  expect(
    await run(
      `do $$ begin for i in 1..9 loop perform ${record("busy")}; end loop; end $$; select ${record("rate_limited")}->>'code'`,
    ),
  ).toBe("temporarily_blocked");
});
test("low-confidence scope guesses count half toward a block", async () => {
  expect(
    (
      await run(
        `do $$ begin for i in 1..8 loop perform ${record("off_topic", "low")}; end loop; end $$; select ${record("off_topic", "low")}->>'code'; select ${record("off_topic", "low")}->>'code'`,
      )
    ).split(/\r?\n/),
  ).toEqual(["off_topic", "temporarily_blocked"]);
});
test("security events cannot be recorded for accounts that do not exist", async () => {
  expect(
    (
      await run(
        `select public.ai_security_record('a1900000-0000-4000-8000-000000000099','off_topic')->>'code'; select count(*) from public.ai_security_events where user_id='a1900000-0000-4000-8000-000000000099'`,
      )
    ).split(/\r?\n/),
  ).toEqual(["account_required", "0"]);
});
test("the zero scheduled identity and unknown users cannot use the account gate", async () => {
  expect(
    (
      await run(
        `select public.ai_begin('00000000-0000-0000-0000-000000000000','assistant','test-protection',10)->>'code'; select public.ai_begin('a1900000-0000-4000-8000-000000000099','assistant','test-protection',10)->>'code'`,
      )
    ).split(/\r?\n/),
  ).toEqual(["account_required", "account_required"]);
});
test("forged scheduled requests cannot spend credits", async () => {
  expect(await run(`select public.ai_begin_scheduled('user-forged-request',10)->>'code'`)).toBe(
    "bad_request",
  );
});
test("scheduled keys for another month are rejected", async () => {
  expect(await run(`select public.ai_begin_scheduled('cron-c-en-1999-01',10)->>'code'`)).toBe(
    "bad_request",
  );
});
