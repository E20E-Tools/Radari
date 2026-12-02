import { expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

if (!isDisposableDatabase(process.env)) throw new Error("disposable_database_required");

const user = "a1560000-0000-4000-8000-000000000001";
const suggestion = "a1560000-0000-4000-8000-000000000002";
const setup = (role: string) => `
  INSERT INTO auth.users(id,email) VALUES('${user}','ai-suggest@local.invalid');
  UPDATE public.user_roles SET role='${role}' WHERE user_id='${user}';
  INSERT INTO public.feature_flags(key,enabled,audience) VALUES('ai_monthly_review',true,'everyone')
    ON CONFLICT(key) DO UPDATE SET enabled=true,audience='everyone';
  INSERT INTO public.ai_suggestions(id,kind,content,model,provider_host,prompt_version,created_by)
    VALUES('${suggestion}','monthly_candidates','{"candidates":[]}','local/model','local.invalid','local','${user}');`;
const asUser = `SET LOCAL ROLE authenticated;
  SELECT set_config('request.jwt.claims','{"sub":"${user}","role":"authenticated","aal":"aal2"}',true);`;
async function run(body: string) {
  const p = Bun.spawn(
    ["psql", "-v", "ON_ERROR_STOP=1", "-qAt", "-c", `BEGIN; ${body}; ROLLBACK;`],
    { stdout: "pipe", stderr: "pipe" },
  );
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  if (code !== 0) throw new Error(err);
  return out.trim().split(/\r?\n/).at(-1);
}
const call = (status: string) =>
  `PERFORM public.ai_suggestion_review_item('${suggestion}','candidate:local','${status}');`;

for (const status of ["accepted", "dismissed"]) {
  test(`editor cannot mark a suggestion ${status}; draft and audit remain unchanged`, async () => {
    const result = await run(`${setup("editor")}
      SELECT public.can_edit_items('${user}');
      CREATE TEMP TABLE before_state AS SELECT
        (SELECT to_jsonb(s) FROM public.ai_suggestions s WHERE id='${suggestion}') draft,
        (SELECT count(*) FROM public.admin_activity) audit_count;
      ${asUser}
      DO $$ BEGIN
        ${call(status)}
        RAISE EXCEPTION 'editor_unexpectedly_authorized';
      EXCEPTION WHEN insufficient_privilege THEN
        IF SQLERRM <> 'forbidden' THEN RAISE; END IF;
      END $$;
      RESET ROLE;
      SELECT b.draft=(SELECT to_jsonb(s) FROM public.ai_suggestions s WHERE id='${suggestion}')
        AND b.audit_count=(SELECT count(*) FROM public.admin_activity)
        AND public.can_edit_items('${user}') FROM before_state b`);
    expect(result).toBe("t");
  });

  test(`active admin can mark a suggestion ${status} with trusted audit`, async () => {
    expect(
      await run(`${setup("admin")} ${asUser}
        SELECT public.ai_suggestion_review_item('${suggestion}',' candidate:local ','${status}');
        RESET ROLE;
        SELECT item_status='{"candidate:local":"${status}"}'::jsonb
          AND reviewed_by='${user}' AND reviewed_at IS NOT NULL AND status='draft'
          AND EXISTS(SELECT 1 FROM public.admin_activity WHERE user_id='${user}'
            AND action='ai_suggestion.item.${status}' AND target='${suggestion}'
            AND details='candidate:local' AND source='database' AND outcome='success' AND trusted)
        FROM public.ai_suggestions WHERE id='${suggestion}'`),
    ).toBe("t");
  });
}

for (const role of ["viewer", "suspended_admin", "missing_identity"]) {
  test(`${role} is denied individual suggestion decisions`, async () => {
    expect(
      await run(`${setup(role === "suspended_admin" ? "admin" : "viewer")}
        ${role === "suspended_admin" ? `UPDATE auth.users SET banned_until=now()+interval '1 day' WHERE id='${user}';` : ""}
        ${role === "missing_identity" ? "SET LOCAL ROLE authenticated;" : asUser}
        DO $$ BEGIN
          ${call("accepted")}
          RAISE EXCEPTION 'unexpected_authorization';
        EXCEPTION WHEN insufficient_privilege THEN
          IF SQLERRM <> 'forbidden' THEN RAISE; END IF;
        END $$;
        RESET ROLE;
        SELECT item_status='{}'::jsonb AND reviewed_by IS NULL AND reviewed_at IS NULL
        FROM public.ai_suggestions WHERE id='${suggestion}'`),
    ).toBe("t");
  });
}

test("disabled monthly review still refuses active admin decisions", async () => {
  expect(
    await run(`${setup("admin")}
      UPDATE public.feature_flags SET enabled=false WHERE key='ai_monthly_review';
      ${asUser}
      DO $$ BEGIN
        ${call("accepted")}
        RAISE EXCEPTION 'disabled_feature_bypassed';
      EXCEPTION WHEN OTHERS THEN
        IF SQLERRM <> 'feature_disabled' THEN RAISE; END IF;
      END $$;
      RESET ROLE;
      SELECT item_status='{}'::jsonb FROM public.ai_suggestions WHERE id='${suggestion}'`),
  ).toBe("t");
});
