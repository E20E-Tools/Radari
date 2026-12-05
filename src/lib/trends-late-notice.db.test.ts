import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// drizzle/migrations/0162_trends_late_notice_once.sql (applied 2026-11-28), rehearsed on the throwaway database:
//   bun run test:db:current src/lib/trends-late-notice.db.test.ts
// Everything runs in one transaction that is rolled back.
const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);
const staged = readFileSync(
  new URL("../../drizzle/migrations/0162_trends_late_notice_once.sql", import.meta.url),
  "utf8",
);

async function psql(sql: string) {
  const p = Bun.spawn(["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1"], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  p.stdin.write(sql);
  p.stdin.end();
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  const lines = out.split(/\r?\n/).filter(Boolean);
  const val = (k: string) => lines.find((l) => l.startsWith(`${k}=`))?.slice(k.length + 1);
  return { err, code, val };
}

const late = (when: string) => String.raw`
UPDATE public.ai_trends_state SET updated_at = ${when}, lease_token = NULL, weekly_enabled = true WHERE id = 1;`;
const count = (k: string) =>
  `SELECT '${k}=' || count(*) FROM public.notification_outbox WHERE event_key LIKE 'ops:trends-late:%';`;

describe.skipIf(!isolated)("trends late notice once per late period (0162)", () => {
  test("repeat checks in a late period send one notice; a new late period sends another", async () => {
    const r = await psql(String.raw`
BEGIN;
${staged}
-- ai_trends is off by default and has no flag row on a fresh database, so insert the rows.
INSERT INTO public.feature_flags(key, enabled)
SELECT k, true FROM unnest(ARRAY['job_alerts','trends','ai_trends','ai']) k
ON CONFLICT (key) DO UPDATE SET enabled = true;
INSERT INTO public.ai_trends_state(id, weekly_enabled) VALUES (1, true) ON CONFLICT (id) DO NOTHING;
DELETE FROM public.notification_outbox WHERE event_key LIKE 'ops:trends-late:%';
${late("now() - interval '10 days'")}
SELECT 'first=' || public.ops_trends_late_check();
SELECT 'again=' || public.ops_trends_late_check();
${count("one")}
${late("now() - interval '1 day'")}
SELECT 'fresh=' || public.ops_trends_late_check();
${late("now() - interval '9 days 3 hours'")}
SELECT 'late2=' || public.ops_trends_late_check();
${count("two")}
SELECT 'key=' || (SELECT event_key FROM public.notification_outbox WHERE event_key LIKE 'ops:trends-late:since:%' LIMIT 1);
ROLLBACK;`);
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    expect(r.val("first")).toBe("true");
    expect(r.val("again")).toBe("true"); // still late, but no second notice
    expect(r.val("one")).toBe("1");
    expect(r.val("fresh")).toBe("false");
    expect(r.val("late2")).toBe("true");
    expect(r.val("two")).toBe("2");
    expect(r.val("key")).toMatch(/^ops:trends-late:since:\d{4}-\d{2}-\d{2}T/);
  }, 30_000);
});
