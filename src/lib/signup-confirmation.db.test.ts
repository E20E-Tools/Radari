import { expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

if (!isDisposableDatabase(process.env)) throw Error("R04 requires isolated PostgreSQL");
const user = "d4000000-0000-4000-8000-000000000001";
function run(body: string) {
  const result = Bun.spawnSync(
    ["psql", "-X", "-v", "ON_ERROR_STOP=1", "-At", "-c", `BEGIN; ${body}; ROLLBACK;`],
    { stdout: "pipe", stderr: "pipe" },
  );
  if (result.exitCode !== 0) throw Error(result.stderr.toString());
  return result.stdout
    .toString()
    .trim()
    .split(/\r?\n/)
    .filter((line) => !["BEGIN", "ROLLBACK"].includes(line))
    .at(-1);
}
function setup(mode: string, email = "member@company.com", confirmed = false, invited = false) {
  return `INSERT INTO public.radar_config(key,value) VALUES('settings','{}') ON CONFLICT(key) DO NOTHING;
    UPDATE public.radar_config SET value='{"signupMode":"${mode}","allowedDomains":["company.com"]}' WHERE key='settings';
    INSERT INTO auth.users(id,email,email_confirmed_at,invited_at,raw_user_meta_data)
    VALUES('${user}','${email}',${confirmed ? "now()" : "NULL"},${invited ? "now()" : "NULL"},'{"role":"admin","invited_at":"2026-10-31"}');`;
}
const role = `SELECT coalesce((SELECT role::text FROM public.user_roles WHERE user_id='${user}'),'none')`;
test("R04 installation never assigns roles to existing confirmed accounts", () => {
  expect(
    run(
      "SELECT count(*) FROM public.user_roles WHERE user_id='d4000000-0000-4000-8000-000000000090'",
    ),
  ).toBe("0");
});
test("R04 baseline receipt prevents preexisting confirmed no-role account regaining access", () => {
  expect(
    run(
      `${setup("open")} UPDATE auth.users SET email_confirmed_at=NULL WHERE id='d4000000-0000-4000-8000-000000000090'; UPDATE auth.users SET email_confirmed_at=now() WHERE id='d4000000-0000-4000-8000-000000000090'; SELECT count(*) FROM public.user_roles WHERE user_id='d4000000-0000-4000-8000-000000000090'`,
    ),
  ).toBe("0");
});
test("R04 preexisting unconfirmed account can receive viewer on first eligible confirmation", () => {
  expect(
    run(
      `${setup("open")} UPDATE auth.users SET email_confirmed_at=now() WHERE id='d4000000-0000-4000-8000-000000000091'; SELECT role FROM public.user_roles WHERE user_id='d4000000-0000-4000-8000-000000000091'`,
    ),
  ).toBe("viewer");
});
for (const mode of ["open", "allowed_domains", "invite_only"]) {
  test(`R04 ${mode} never grants an unconfirmed mailbox a role`, () => {
    expect(run(`${setup(mode, undefined, false, true)} ${role}`)).toBe("none");
  });
}
for (const mode of ["open", "allowed_domains"]) {
  test(`R04 ${mode} grants viewer on later email confirmation`, () => {
    expect(
      run(
        `${setup(mode)} UPDATE auth.users SET email_confirmed_at=now() WHERE id='${user}'; ${role}`,
      ),
    ).toBe("viewer");
  });
}
test("R04 invite-only rejects forged user metadata even after confirmation", () => {
  expect(run(`${setup("invite_only", undefined, true)} ${role}`)).toBe("none");
});
test("R04 trusted invitation grants viewer only after confirmation", () => {
  expect(
    run(
      `${setup("invite_only", undefined, false, true)} UPDATE auth.users SET email_confirmed_at=now() WHERE id='${user}'; ${role}`,
    ),
  ).toBe("viewer");
});
test("R04 allowed domains rejects lookalike suffix after confirmation", () => {
  expect(
    run(
      `${setup("allowed_domains", "member@company.com.evil.io")} UPDATE auth.users SET email_confirmed_at=now() WHERE id='${user}'; ${role}`,
    ),
  ).toBe("none");
});
test("R04 invalid signup mode fails closed", () => {
  expect(run(`${setup("unknown", undefined, true)} ${role}`)).toBe("none");
});
test("R04 confirmation preserves an existing assigned editor role", () => {
  expect(
    run(
      `${setup("open")} INSERT INTO public.user_roles(user_id,role) VALUES('${user}','editor'); UPDATE auth.users SET email_confirmed_at=now() WHERE id='${user}'; ${role}`,
    ),
  ).toBe("editor");
});
test("R04 repeated confirmation does not restore a removed role", () => {
  expect(
    run(
      `${setup("open", undefined, true)} DELETE FROM public.user_roles WHERE user_id='${user}'; UPDATE auth.users SET email_confirmed_at=now() WHERE id='${user}'; ${role}`,
    ),
  ).toBe("none");
});
test("R04 internal eligibility helper remains unavailable to clients", () => {
  expect(
    run(
      "SELECT has_function_privilege('anon','public.signup_email_allowed(text,boolean)','EXECUTE') OR has_function_privilege('authenticated','public.signup_email_allowed(text,boolean)','EXECUTE')",
    ),
  ).toBe("f");
});
test("R04 fresh settings default to invitation-only, not open signup", () => {
  expect(
    run(
      `${setup("open")} UPDATE public.radar_config SET value='{}' WHERE key='settings'; UPDATE auth.users SET email_confirmed_at=now() WHERE id='${user}'; ${role}`,
    ),
  ).toBe("none");
});
test("R04 fresh settings accept a trusted confirmed invitation", () => {
  expect(
    run(
      `${setup("open", undefined, false, true)} UPDATE public.radar_config SET value='{}' WHERE key='settings'; UPDATE auth.users SET email_confirmed_at=now() WHERE id='${user}'; ${role}`,
    ),
  ).toBe("viewer");
});
test("R04 configured domains retain exact-domain default on confirmation", () => {
  expect(
    run(
      `${setup("open")} UPDATE public.radar_config SET value=value-'signupMode' WHERE key='settings'; UPDATE auth.users SET email_confirmed_at=now() WHERE id='${user}'; ${role}`,
    ),
  ).toBe("viewer");
});
test("R04 malformed domain configuration denies without breaking confirmation", () => {
  expect(
    run(
      `${setup("allowed_domains")} UPDATE public.radar_config SET value=jsonb_set(value,'{allowedDomains}','42') WHERE key='settings'; UPDATE auth.users SET email_confirmed_at=now() WHERE id='${user}'; ${role}`,
    ),
  ).toBe("none");
});
test("R04 missing settings deny even a trusted confirmed invitation", () => {
  expect(
    run(
      `${setup("invite_only", undefined, false, true)} DELETE FROM public.radar_config WHERE key='settings'; UPDATE auth.users SET email_confirmed_at=now() WHERE id='${user}'; ${role}`,
    ),
  ).toBe("none");
});
for (const value of ["null", "42", "true", "[]", '"open"']) {
  test(`R04 invalid whole settings ${value} deny without aborting confirmation`, () => {
    expect(
      run(
        `${setup("invite_only", undefined, false, true)} UPDATE public.radar_config SET value='${value}' WHERE key='settings'; UPDATE auth.users SET email_confirmed_at=now() WHERE id='${user}'; ${role}`,
      ),
    ).toBe("none");
  });
}
test("R04 explicit null mode is invalid rather than defaulted", () => {
  expect(
    run(
      `${setup("open")} UPDATE public.radar_config SET value=jsonb_set(value,'{signupMode}','null') WHERE key='settings'; UPDATE auth.users SET email_confirmed_at=now() WHERE id='${user}'; ${role}`,
    ),
  ).toBe("none");
});
test("R04 domain arrays reject malformed elements without aborting confirmation", () => {
  expect(
    run(
      `${setup("allowed_domains")} UPDATE public.radar_config SET value=jsonb_set(value,'{allowedDomains}','["company.com",42]') WHERE key='settings'; UPDATE auth.users SET email_confirmed_at=now() WHERE id='${user}'; ${role}`,
    ),
  ).toBe("none");
});
test("R04 clearing confirmation cannot restore a revoked automatic role", () => {
  expect(
    run(
      `${setup("open", undefined, true)} DELETE FROM public.user_roles WHERE user_id='${user}'; UPDATE auth.users SET email_confirmed_at=NULL WHERE id='${user}'; UPDATE auth.users SET email_confirmed_at=now() WHERE id='${user}'; ${role}`,
    ),
  ).toBe("none");
});
for (const mode of ["open", "allowed_domains", "invite_only"]) {
  test(`R04 ${mode} confirmed inserts receive exactly one viewer role`, () => {
    expect(
      run(
        `${setup(mode, undefined, true, true)} SELECT count(*)::text||':'||min(role::text) FROM public.user_roles WHERE user_id='${user}'`,
      ),
    ).toBe("1:viewer");
  });
}
for (const existingRole of ["viewer", "editor", "admin"]) {
  test(`R04 first confirmation preserves assigned ${existingRole}`, () => {
    expect(
      run(
        `${setup("open")} INSERT INTO public.user_roles(user_id,role) VALUES('${user}','${existingRole}'); UPDATE auth.users SET email_confirmed_at=now() WHERE id='${user}'; ${role}`,
      ),
    ).toBe(existingRole);
  });
}
test("R04 suspended unconfirmed account is not automatically granted a role", () => {
  expect(
    run(
      `${setup("open")} UPDATE auth.users SET banned_until=now()+interval '1 day',email_confirmed_at=now() WHERE id='${user}'; ${role}`,
    ),
  ).toBe("none");
});
test("R04 confirmation preserves suspension and denies active admin access", () => {
  expect(
    run(
      `${setup("open")} INSERT INTO public.user_roles(user_id,role) VALUES('${user}','admin'); UPDATE auth.users SET banned_until=now()+interval '1 day',email_confirmed_at=now() WHERE id='${user}'; SELECT public.is_active_admin('${user}')`,
    ),
  ).toBe("f");
  expect(
    run(
      `${setup("open")} INSERT INTO public.user_roles(user_id,role) VALUES('${user}','admin'); UPDATE auth.users SET banned_until=now()+interval '1 day',email_confirmed_at=now() WHERE id='${user}'; ${role}`,
    ),
  ).toBe("admin");
});
test("R04 changing email and reconfirming never recreates a revoked role", () => {
  expect(
    run(
      `${setup("open", undefined, true)} DELETE FROM public.user_roles WHERE user_id='${user}'; UPDATE auth.users SET email='other@company.com',email_confirmed_at=NULL WHERE id='${user}'; UPDATE auth.users SET email_confirmed_at=now() WHERE id='${user}'; ${role}`,
    ),
  ).toBe("none");
});
test("R04 denied first confirmation is not silently reprocessed after opening signup", () => {
  expect(
    run(
      `${setup("invite_only", undefined, true)} UPDATE public.radar_config SET value=jsonb_set(value,'{signupMode}','"open"') WHERE key='settings'; UPDATE auth.users SET email_confirmed_at=NULL WHERE id='${user}'; UPDATE auth.users SET email_confirmed_at=now() WHERE id='${user}'; ${role}`,
    ),
  ).toBe("none");
});
test("R04 case and whitespace domain normalization remains exact", () => {
  expect(
    run(
      `${setup("allowed_domains", "member@COMPANY.COM")} UPDATE public.radar_config SET value=jsonb_set(value,'{allowedDomains}','[" COMPANY.COM ","company.com"]') WHERE key='settings'; UPDATE auth.users SET email_confirmed_at=now() WHERE id='${user}'; ${role}`,
    ),
  ).toBe("viewer");
});
for (const email of [
  "missing-at",
  "@company.com",
  "member@",
  "member@@company.com",
  "member @company.com",
]) {
  test(`R04 invalid invited mailbox ${email} remains unprivileged`, () => {
    expect(run(`${setup("invite_only", email, true, true)} ${role}`)).toBe("none");
  });
}
test("R04 first-confirmation receipts are hidden and immutable to clients", () => {
  expect(
    run(
      "SELECT bool_or(has_table_privilege(r,'public.signup_confirmation_receipts',p)) FROM unnest(ARRAY['anon','authenticated']) r CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) p",
    ),
  ).toBe("f");
});
test("R04 internal functions retain explicit service grants and safe search paths", () => {
  expect(
    run(
      "SELECT bool_and(NOT has_function_privilege('anon',p.oid,'EXECUTE') AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE') AND has_function_privilege('service_role',p.oid,'EXECUTE') AND p.prosecdef AND array_to_string(p.proconfig,',') LIKE '%public, pg_temp%') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('signup_policy_mode','signup_email_allowed','handle_first_admin')",
    ),
  ).toBe("t");
});
