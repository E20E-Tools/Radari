import { describe, expect, test } from "bun:test";

// Committee vote lock (drizzle/migrations/0158_gov_vote_item_lock.sql, review 2026-11-27 M2; applied 2026-11-27),
// checked as installed in the test snapshot with two real sessions. Run alone:
//   bun run test:db:current src/lib/gov-vote-lock.db.test.ts
// The case that showed the race on the pre-0158 function was removed once the snapshot included 0158.
// The fixture is committed (two sessions cannot share an open transaction); the database is
// disposable and built fresh for this file.
const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);

const ITEM = "0a7e0000-0000-4000-8000-000000000001";
const M1 = "0a7e0000-0000-4000-8000-0000000000a1";
const M2 = "0a7e0000-0000-4000-8000-0000000000a2";
const M3 = "0a7e0000-0000-4000-8000-0000000000a3";

async function psql(sql: string, appName = "lock-test") {
  const p = Bun.spawn(["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1"], {
    env: { ...process.env, PGAPPNAME: appName },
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
  const lines = out.split(/\r?\n/).filter(Boolean); // psql on Windows ends lines with \r\n
  const val = (k: string) => lines.find((l) => l.startsWith(`${k}=`))?.slice(k.length + 1);
  return { out, err, code, val };
}

/** Fresh item in circulation (open for votes) with three voting members and no votes. */
const reset = String.raw`
SET session_replication_role = replica; -- fixture only: skip feature/audit triggers
DELETE FROM public.gov_votes WHERE item_id = '${ITEM}';
DELETE FROM public.gov_circulations WHERE item_id = '${ITEM}';
DELETE FROM public.gov_items WHERE id = '${ITEM}';
INSERT INTO public.gov_members(id, name, role, active) VALUES
  ('${M1}','Lock member 1','member',true), ('${M2}','Lock member 2','member',true),
  ('${M3}','Lock member 3','chair',true)
  ON CONFLICT (id) DO NOTHING;
INSERT INTO public.gov_items(id, title, status, due_at)
  VALUES ('${ITEM}', 'Lock rehearsal', 'in_circulation', now() + interval '7 days');
INSERT INTO public.gov_circulations(item_id, closes_at) VALUES ('${ITEM}', now() + interval '1 day');
SET session_replication_role = origin;`;

/** Advisory lock the decider holds while it holds the item row; the voter's start signal. */
const HOLDING = 4_158_001;

/** How long each session waits for the other one's signal (cold psql starts on CI can take seconds). */
const SIGNAL_WAIT_STEPS = 1200; // x 0.05 s = 60 s

/**
 * Waits until the voter session is connected (a cold psql start can take longer than the hold, and
 * the vote then lands after the decision instead of during it), then holds the item row FOR UPDATE
 * (as gov_decide does) plus a transaction advisory lock that signals it, waits, and records the
 * decision. pg_locks is the signal because matching the decider's query text in pg_stat_activity
 * never matched on CI. A signal that never comes fails the run instead of racing on.
 */
const decider = String.raw`
DO $r$ BEGIN
  FOR i IN 1..${SIGNAL_WAIT_STEPS} LOOP
    IF EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name = 'lock-voter') THEN RETURN; END IF;
    PERFORM pg_sleep(0.05);
  END LOOP;
  RAISE EXCEPTION 'lock test: the voter session never connected';
END $r$;
BEGIN;
SELECT 1 FROM public.gov_items WHERE id = '${ITEM}' FOR UPDATE;
SELECT pg_advisory_xact_lock(${HOLDING});
SELECT pg_sleep(2) AS decider_holding_lock;
SET LOCAL session_replication_role = replica;
UPDATE public.gov_items SET status = 'decided', decided_at = now() WHERE id = '${ITEM}';
COMMIT;`;

/**
 * Waits until the decider holds the lock, then casts a vote while the decision is in progress. It
 * never votes without that signal: before, it voted after 5 s regardless, and when the decider's
 * psql started slowly the vote landed before the decision and was accepted (a CI flake).
 */
const lateVote = (member: string) => String.raw`
DO $w$ BEGIN
  FOR i IN 1..${SIGNAL_WAIT_STEPS} LOOP
    IF EXISTS (SELECT 1 FROM pg_locks
      WHERE locktype = 'advisory' AND objid = ${HOLDING} AND granted AND pid <> pg_backend_pid()) THEN
      RETURN;
    END IF;
    PERFORM pg_sleep(0.05);
  END LOOP;
  RAISE EXCEPTION 'lock test: the decider never took the item lock';
END $w$;
SELECT 'vote=' || CASE WHEN (SELECT true FROM (SELECT public.gov_vote_write('${ITEM}','${member}','approve',NULL)) x) THEN 'ok' END;`;

async function raceOnce() {
  const fx = await psql(reset);
  if (fx.code !== 0) throw new Error(`fixture failed: ${fx.err}`);
  const [decide, vote] = await Promise.all([psql(decider), psql(lateVote(M1), "lock-voter")]);
  const after = await psql(
    `SELECT 'status=' || status FROM public.gov_items WHERE id = '${ITEM}';
     SELECT 'votes=' || count(*) FROM public.gov_votes WHERE item_id = '${ITEM}';`,
  );
  return { decide, vote, after };
}

describe.skipIf(!isolated)("committee vote lock (0158, M2)", () => {
  test("0158 function: the vote waits for the decision and is then refused", async () => {
    const started = Date.now();
    const r = await raceOnce();
    expect(r.decide.err).not.toContain("lock test:");
    expect(r.vote.err).not.toContain("lock test:");
    expect(r.decide.code).toBe(0);
    expect(r.vote.code).not.toBe(0);
    expect(r.vote.err).toContain("Voting is not open for this item.");
    expect(Date.now() - started).toBeGreaterThanOrEqual(1500); // it waited for the decider
    expect(r.after.val("status")).toBe("decided");
    expect(r.after.val("votes")).toBe("0");
  }, 150_000);

  test("0158 function: open voting still works, votes on one item do not block each other", async () => {
    expect((await psql(reset)).code).toBe(0);
    // One session holds its vote's FOR SHARE open; a second member votes meanwhile.
    const holder = psql(String.raw`
BEGIN;
SELECT public.gov_vote_write('${ITEM}','${M1}','approve',NULL);
SELECT pg_sleep(1.5) AS voter_holding_share;
COMMIT;`);
    const second = await psql(String.raw`
DO $w$ BEGIN
  FOR i IN 1..100 LOOP
    EXIT WHEN EXISTS (SELECT 1 FROM pg_stat_activity
      WHERE state = 'active' AND query LIKE '%voter_holding_share%' AND pid <> pg_backend_pid());
    PERFORM pg_sleep(0.05);
  END LOOP;
END $w$;
SET lock_timeout = '500ms';
SELECT public.gov_vote_write('${ITEM}','${M2}','reject',NULL);
SELECT 'second=ok';`);
    const first = await holder;
    expect(first.code).toBe(0);
    expect(second.err).toBe("");
    expect(second.val("second")).toBe("ok");
    const after = await psql(String.raw`
SELECT public.gov_vote_write('${ITEM}','${M1}','abstain',NULL); -- changing a vote still works
SELECT 'votes=' || string_agg(vote, ',' ORDER BY vote) FROM public.gov_votes WHERE item_id = '${ITEM}';
SELECT 'grant=' || has_function_privilege('authenticated','public.gov_vote_write(uuid,uuid,text,uuid)','EXECUTE');
SELECT 'definer=' || (prosecdef AND proconfig::text LIKE '%pg_temp%') FROM pg_proc WHERE proname = 'gov_vote_write';`);
    expect(after.err).toBe("");
    expect(after.val("votes")).toBe("abstain,reject");
    expect(after.val("grant")).toBe("false");
    expect(after.val("definer")).toBe("true");
  }, 30_000);
});
