import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { ARCHITECTURE_ASSISTANTS } from "./ai-architecture";

const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);

// Staged architecture assistant switches (drizzle/migrations/0154_ai_architecture_assistants.sql)
// rehearsed on the current schema, inside one rolled-back transaction. Run alone:
//   bun run test:db:current src/lib/ai-architecture-assistants.db.test.ts
const staged = readFileSync(
  new URL("../../drizzle/migrations/0154_ai_architecture_assistants.sql", import.meta.url),
  "utf8",
);

const A = "a7c00000-0000-4000-8000-000000000001"; // admin
const E = "a7c00000-0000-4000-8000-000000000002"; // editor
const keys = `ARRAY[${ARCHITECTURE_ASSISTANTS.map((k) => `'${k}'`).join(",")}]`;
const as = (u: string) =>
  `SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','{"sub":"${u}","role":"authenticated","aal":"aal2"}',true);`;
const allowedCount = (label: string) =>
  `SELECT '${label}:' || count(*) FILTER (WHERE public.feature_allowed(k)) FROM unnest(${keys}) k;`;
const set = (changes: { key: string; enabled: boolean; audience: string }[], reason: string) =>
  `SELECT public.feature_flag_set('${JSON.stringify(changes)}'::jsonb, '${reason}') IS NOT NULL;`;

const SQL = String.raw`
BEGIN;
SET LOCAL client_min_messages = warning;
INSERT INTO auth.users(id, email) VALUES
  ('${A}','arch-admin@example.invalid'), ('${E}','arch-editor@example.invalid')
  ON CONFLICT (id) DO NOTHING;
INSERT INTO public.user_roles(user_id, role) VALUES ('${A}','admin'), ('${E}','editor')
  ON CONFLICT (user_id) DO UPDATE SET role = excluded.role;
${staged}
-- Applying twice changes nothing (idempotent).
${staged}
SELECT 'registry:' || count(*) FROM public.feature_registry
  WHERE key = ANY(${keys}) AND NOT core AND NOT default_on AND depends_on = ARRAY['ai'] AND depends_on_any = '{}';
SELECT 'flags-off:' || count(*) FROM public.feature_flags WHERE key = ANY(${keys}) AND NOT enabled;
SELECT 'admins-only:' || string_agg(key, ',') FROM public.feature_flags WHERE key = ANY(${keys}) AND audience = 'admins';
${as(A)}
${allowedCount("admin-installed")}
${set(
  ARCHITECTURE_ASSISTANTS.map((key) => ({
    key,
    enabled: true,
    audience: key === "ai_owner_suggestion" ? "admins" : "signed_in",
  })),
  "Rehearsal enable",
)}
${allowedCount("admin-on")}
RESET ROLE;
${as(E)}
${allowedCount("editor-on")}
SELECT 'editor-owner:' || public.feature_allowed('ai_owner_suggestion');
RESET ROLE;
${as(A)}
${set([{ key: "ai", enabled: false, audience: "everyone" }], "Rehearsal AI off")}
${allowedCount("ai-off")}
${set([{ key: "ai", enabled: true, audience: "everyone" }], "Rehearsal AI on")}
${set([{ key: "ai_adr_review", enabled: false, audience: "signed_in" }], "Rehearsal one off")}
${allowedCount("one-off")}
SELECT 'ai-still:' || public.feature_allowed('ai');
RESET ROLE;
ROLLBACK;
`;

describe.skipIf(!isolated)("architecture assistant switches (staged)", () => {
  test("install off, enable through the audited switch, follow AI services and audiences", async () => {
    const p = Bun.spawn(["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1"], {
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
    p.stdin.write(SQL);
    p.stdin.end();
    const [out, err, code] = await Promise.all([
      new Response(p.stdout).text(),
      new Response(p.stderr).text(),
      p.exited,
    ]);
    expect(err).toBe("");
    expect(code).toBe(0);
    const lines = out.split(/\r?\n/).filter((l) => /^[a-z-]+:/.test(l)); // psql on Windows: \r\n
    expect(lines).toEqual([
      "registry:6",
      "flags-off:6",
      "admins-only:ai_owner_suggestion",
      "admin-installed:0",
      "admin-on:6",
      "editor-on:5",
      "editor-owner:false",
      "ai-off:0",
      "one-off:5",
      "ai-still:true",
    ]);
  });
});
