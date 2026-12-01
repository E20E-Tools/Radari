import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// drizzle/migrations/0166_merge_permissive_read_policies.sql (applied 2026-12-01), rehearsed on the throwaway
// database:  bun run test:db:current src/lib/merge-read-policies.db.test.ts
// One transaction, rolled back: who can read which rows must be identical before and after.
const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);
const staged = readFileSync(
  new URL("../../drizzle/migrations/0166_merge_permissive_read_policies.sql", import.meta.url),
  "utf8",
);

const OWNER = "0c0e0000-0000-4000-8000-00000000c1a1";
const OTHER = "0c0e0000-0000-4000-8000-00000000c1a2";
const EDITOR = "0c0e0000-0000-4000-8000-00000000c1a3";
const ADMIN = "0c0e0000-0000-4000-8000-00000000c1a4";
const NOROLE = "0c0e0000-0000-4000-8000-00000000c1a5";
const PEOPLE = { OWNER, OTHER, EDITOR, ADMIN, NOROLE };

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
  return { lines: out.split(/\r?\n/).filter(Boolean), err, code };
}

/** Rows each person can read in both tables, one `phase:who=requests,events` line each. */
const visibility = (phase: string) =>
  Object.entries(PEOPLE)
    .map(
      ([who, id]) => String.raw`
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated"}',true);
SELECT '${phase}:${who}=' || (SELECT count(*) FROM public.technology_requests) || ',' || (SELECT count(*) FROM public.radar_change_events);
RESET ROLE;`,
    )
    .join("\n") +
  // Visitors are kept out by table privileges (no SELECT grant), which this change does not touch.
  String.raw`
SELECT '${phase}:ANON=' || has_table_privilege('anon','public.technology_requests','SELECT') || ',' || has_table_privilege('anon','public.radar_change_events','SELECT');`;

describe.skipIf(!isolated)("merged read policies (0166)", () => {
  test("every person reads the same requests and change events before and after", async () => {
    const r = await psql(String.raw`
BEGIN;
UPDATE public.feature_flags SET enabled = true, audience = 'signed_in' WHERE key = 'requests';
INSERT INTO auth.users(id, email) VALUES
  ('${OWNER}','owner@mp.invalid'),('${OTHER}','other@mp.invalid'),('${EDITOR}','editor@mp.invalid'),
  ('${ADMIN}','admin@mp.invalid'),('${NOROLE}','norole@mp.invalid');
UPDATE public.user_roles SET role = 'viewer' WHERE user_id IN ('${OWNER}','${OTHER}');
UPDATE public.user_roles SET role = 'editor' WHERE user_id = '${EDITOR}';
UPDATE public.user_roles SET role = 'admin' WHERE user_id = '${ADMIN}';
DELETE FROM public.user_roles WHERE user_id = '${NOROLE}';
SET session_replication_role = replica;
INSERT INTO public.technology_requests(id, user_id, kind, payload)
  VALUES ('0c0e0000-0000-4000-8000-00000000c1b1', '${OWNER}', 'add', '{"name":"MP Kafka","requesterName":"Owner"}');
INSERT INTO public.radar_change_events(item_id, operation, actor)
  VALUES ('mp-kafka', 'create', '${EDITOR}');
SET session_replication_role = origin;
${visibility("before")}
${staged}
${visibility("after")}
SELECT 'permissive=' || string_agg(c.relname || ':' || p.polname, '|' ORDER BY c.relname)
  FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
  WHERE c.relname IN ('radar_change_events','technology_requests') AND p.polcmd = 'r' AND p.polpermissive;
ROLLBACK;`);
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    const get = (key: string) =>
      r.lines.find((l) => l.startsWith(`${key}=`))?.slice(key.length + 1);
    for (const who of [...Object.keys(PEOPLE), "ANON"]) {
      expect(get(`after:${who}`)).toBe(get(`before:${who}`)!);
    }
    // Not trivially equal: the requester reads their request, another viewer does not, no one
    // without a role reads either table, and viewers read change events.
    expect(get("before:OWNER")).toBe("1,1");
    expect(get("before:OTHER")).toBe("0,1");
    expect(get("before:NOROLE")).toBe("0,0");
    expect(get("before:EDITOR")).toBe("1,1");
    expect(get("before:ADMIN")).toBe("1,1");
    expect(get("before:ANON")).toBe("false,false");
    expect(get("permissive")).toBe(
      "radar_change_events:Role holders read change events|technology_requests:Owners, committee and admins read requests",
    );
  });
});
