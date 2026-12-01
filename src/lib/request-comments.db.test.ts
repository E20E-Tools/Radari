import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// drizzle/migrations/0163_request_comments.sql (applied 2026-11-28), rehearsed on the throwaway database:
//   bun run test:db:current src/lib/request-comments.db.test.ts
// Each case runs in one transaction that is rolled back.
const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);
const staged = readFileSync(
  new URL("../../drizzle/migrations/0163_request_comments.sql", import.meta.url),
  "utf8",
);
// Applied on top (0164, 2026-11-29): replies also notify the thread starter.
const replyNotice = readFileSync(
  new URL("../../drizzle/migrations/0164_request_comment_reply_notice.sql", import.meta.url),
  "utf8",
);

const OWNER = "0c0e0000-0000-4000-8000-0000000000a1";
const ADMIN = "0c0e0000-0000-4000-8000-0000000000a2";
const OTHER = "0c0e0000-0000-4000-8000-0000000000a3";
const REQ = "0c0e0000-0000-4000-8000-0000000000b1";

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

const as = (id: string) =>
  `SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated"}',true);`;
const setup = String.raw`
BEGIN;
-- The migration drops policies "IF EXISTS"; its NOTICE is not an error.
SET client_min_messages = warning;
${staged}
UPDATE public.feature_flags SET enabled = true, audience = 'signed_in' WHERE key IN ('requests','request_comments');
INSERT INTO auth.users(id, email) VALUES ('${OWNER}','owner@rc.invalid'),('${ADMIN}','admin@rc.invalid'),('${OTHER}','other@rc.invalid');
UPDATE public.user_roles SET role = 'admin' WHERE user_id = '${ADMIN}';
UPDATE public.user_roles SET role = 'viewer' WHERE user_id IN ('${OWNER}','${OTHER}');
SET session_replication_role = replica;
INSERT INTO public.technology_requests(id, user_id, kind, payload)
  VALUES ('${REQ}', '${OWNER}', 'add', '{"name":"RC Kafka","requesterName":"Owner"}');
SET session_replication_role = origin;`;

describe.skipIf(!isolated)("request comments (0163)", () => {
  test("requester and admin can comment, reply, mention and resolve; others cannot", async () => {
    const r = await psql(String.raw`${setup}
${as(OWNER)}
SELECT 'people=' || string_agg(display_name, ',' ORDER BY display_name) FROM public.request_comment_people('${REQ}');
CREATE TEMP TABLE t AS SELECT public.request_comment_add('${REQ}', NULL, ' Can we pilot first? ', ARRAY['${ADMIN}'::uuid,'${OTHER}'::uuid,'${OWNER}'::uuid]) AS id;
GRANT SELECT ON t TO authenticated;
RESET ROLE; ${as(ADMIN)}
SELECT 'reply=' || (public.request_comment_add('${REQ}', (SELECT id FROM t), 'Yes, two teams.', '{}') IS NOT NULL);
SELECT 'seen=' || count(*) FROM public.request_comments WHERE request_id = '${REQ}';
SELECT public.request_comment_resolve((SELECT id FROM t), true);
RESET ROLE;
SELECT 'body=' || body FROM public.request_comments WHERE id = (SELECT id FROM t);
SELECT 'mentions=' || array_to_string(mentions, ',') FROM public.request_comments WHERE id = (SELECT id FROM t);
SELECT 'resolved=' || (resolved_at IS NOT NULL) FROM public.request_comments WHERE id = (SELECT id FROM t);
SELECT 'notice=' || count(*) || ':' || bool_and(request_id = '${REQ}') FROM public.notifications WHERE dedupe_key LIKE 'request-comment:%';
${as(OTHER)}
SELECT 'other_sees=' || count(*) FROM public.request_comments;
ROLLBACK;`);
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    expect(r.val("people")).toBe("admin,owner");
    expect(r.val("reply")).toBe("true");
    expect(r.val("seen")).toBe("2");
    expect(r.val("body")).toBe("Can we pilot first?");
    // Only the admin: the outsider cannot read the request and the author is never notified.
    expect(r.val("mentions")).toBe(ADMIN);
    expect(r.val("resolved")).toBe("true");
    expect(r.val("notice")).toBe("1:true");
    expect(r.val("other_sees")).toBe("0");
  }, 30_000);

  test("outsiders cannot comment, replies stay one level, direct writes are refused", async () => {
    const outsider = await psql(
      `${setup} ${as(OTHER)} SELECT public.request_comment_add('${REQ}', NULL, 'hi', '{}'); ROLLBACK;`,
    );
    expect(outsider.code).not.toBe(0);
    expect(outsider.err).toContain("not_authorized");
    const nested = await psql(String.raw`${setup} ${as(OWNER)}
CREATE TEMP TABLE t AS SELECT public.request_comment_add('${REQ}', NULL, 'top', '{}') AS id;
CREATE TEMP TABLE u AS SELECT public.request_comment_add('${REQ}', (SELECT id FROM t), 'reply', '{}') AS id;
SELECT public.request_comment_add('${REQ}', (SELECT id FROM u), 'reply to reply', '{}');
ROLLBACK;`);
    expect(nested.code).not.toBe(0);
    expect(nested.err).toContain("Replies go to a comment on the same request.");
    const direct = await psql(
      `${setup} ${as(OWNER)} INSERT INTO public.request_comments(request_id, author_id, body) VALUES ('${REQ}','${OWNER}','x'); ROLLBACK;`,
    );
    expect(direct.code).not.toBe(0);
    expect(direct.err).toContain("permission denied");
    const resolveOther = await psql(String.raw`${setup} ${as(ADMIN)}
CREATE TEMP TABLE t AS SELECT public.request_comment_add('${REQ}', NULL, 'admin note', '{}') AS id;
GRANT SELECT ON t TO authenticated;
RESET ROLE; ${as(OWNER)}
SELECT public.request_comment_resolve((SELECT id FROM t), true);
ROLLBACK;`);
    expect(resolveOther.code).not.toBe(0);
    expect(resolveOther.err).toContain("Only the author or an admin can resolve a thread.");
  }, 30_000);

  test("a reply tells the thread starter once, not when they reply or are mentioned", async () => {
    const r = await psql(String.raw`${setup}
${replyNotice}
${as(OWNER)}
CREATE TEMP TABLE t AS SELECT public.request_comment_add('${REQ}', NULL, 'Pilot first?', '{}') AS id;
GRANT SELECT ON t TO authenticated;
SELECT public.request_comment_add('${REQ}', (SELECT id FROM t), 'Adding detail myself.', '{}');
RESET ROLE; ${as(ADMIN)}
SELECT public.request_comment_add('${REQ}', (SELECT id FROM t), 'Yes, two teams.', '{}');
SELECT public.request_comment_add('${REQ}', (SELECT id FROM t), 'And @owner, see above.', ARRAY['${OWNER}'::uuid]);
RESET ROLE;
SELECT 'reply_notice=' || count(*) || ':' || bool_and(user_id = '${OWNER}' AND request_id = '${REQ}')
  FROM public.notifications WHERE dedupe_key LIKE 'request-comment-reply:%';
SELECT 'mention_notice=' || count(*) FROM public.notifications WHERE dedupe_key LIKE 'request-comment:%';
ROLLBACK;`);
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    // Owner's own reply: none. Admin's plain reply: one. Admin's reply that mentions the owner:
    // the mention notice only, so the owner is told once.
    expect(r.val("reply_notice")).toBe("1:true");
    expect(r.val("mention_notice")).toBe("1");
  }, 30_000);
});
