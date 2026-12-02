import { expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

if (!isDisposableDatabase(process.env))
  throw Error("webhook gate test requires isolated PostgreSQL");

function run(body: string) {
  const r = Bun.spawnSync(
    ["psql", "-X", "-v", "ON_ERROR_STOP=1", "-At", "-c", `BEGIN; ${body}; ROLLBACK;`],
    {
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  if (r.exitCode !== 0) throw Error(r.stderr.toString());
  return r.stdout
    .toString()
    .trim()
    .split(/\r?\n/)
    .filter((l) => !["BEGIN", "ROLLBACK"].includes(l))
    .at(-1);
}
const FEATURE_ON = `INSERT INTO public.feature_flags(key,enabled,audience,reason) VALUES('webhooks',true,'everyone','test')
  ON CONFLICT(key) DO UPDATE SET enabled=true`;
const FEATURE_OFF = `INSERT INTO public.feature_flags(key,enabled,audience,reason) VALUES('webhooks',false,'everyone','test')
  ON CONFLICT(key) DO UPDATE SET enabled=false`;
const CHANNEL = `INSERT INTO public.webhook_channels(name,kind,url,events,enabled)
  VALUES('t','slack','https://hooks.slack.com/services/T/B/X','{ring_move}',true)`;
const RING_CHANGE = `DELETE FROM public.team_webhook_queue;
  INSERT INTO public.radar_change_events(item_id,operation,before,after,reason,source)
  VALUES('gate-item','update','{"ring":"trial"}','{"ring":"adopt"}','test','test');
  SELECT count(*) FROM public.team_webhook_queue`;

test("feature off: a ring change enqueues nothing", () => {
  expect(run(`${FEATURE_OFF}; ${CHANNEL}; ${RING_CHANGE}`)).toBe("0");
});
test("feature on, no enabled channel: nothing is enqueued", () => {
  expect(
    run(`${FEATURE_ON}; UPDATE public.webhook_channels SET enabled=false; ${RING_CHANGE}`),
  ).toBe("0");
});
test("feature on with one enabled channel: a ring change is enqueued", () => {
  expect(run(`${FEATURE_ON}; ${CHANNEL}; ${RING_CHANGE}`)).toBe("1");
});
test("webhook_claim_batch never returns discarded rows", () => {
  expect(
    run(`DELETE FROM public.team_webhook_queue;
      INSERT INTO public.team_webhook_queue(item_id,to_ring,event,last_error) VALUES
        ('a','adopt','ring_move','discarded'),('b','adopt','ring_move','dead'),('c','adopt','ring_move',NULL);
      SELECT string_agg(item_id, ',' ORDER BY item_id) FROM public.webhook_claim_batch(100)`),
  ).toBe("c");
});
