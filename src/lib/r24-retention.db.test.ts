// R24 retention (rehearsal). Runs only in the disposable local Postgres runner.
import { describe, expect, test, beforeAll, setDefaultTimeout } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";
// Each test starts real PostgreSQL sessions (about 2-5 s, more on a loaded machine), which the
// 5 s default often exceeded; a timeout also leaves sessions open that starve later files.
setDefaultTimeout(30_000);

const isolated =
  isDisposableDatabase(process.env) && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB;
async function q(sql: string) {
  if (!isolated) throw new Error("R24 tests require the disposable database runner");
  const p = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", sql], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { ok: code === 0, out: (out + err).trim() };
}
const count = async (sql: string) => Number((await q(`select count(*) from ${sql}`)).out);

describe.skipIf(!isolated)("R24 retention", () => {
  let history = 0;
  beforeAll(async () => {
    history = await count("radar_change_events");
    const r = await q(`
      truncate radar_events, radar_event_visitors, api_rate_limits, radar_event_limits,
        ai_usage, assistant_logs, radar_snapshots cascade;
      truncate notifications, notification_outbox cascade;
      insert into radar_events(kind, visitor_id, created_at) values
        ('view','old', now()-interval '91 days'), ('view','new', now()-interval '89 days');
      insert into radar_event_visitors(day, fingerprint) values
        (current_date-31,'old'), (current_date-29,'new');
      insert into api_rate_limits(client_hash, endpoint, window_start, request_count, limited_count) values
        ('a','x', now()-interval '8 days',1,0), ('b','x', now()-interval '6 days',1,0);
      insert into notification_outbox(id, event_key, kind, payload, created_at, processed_at) values
        (1,'old','k','{}', now()-interval '200 days', now()-interval '200 days'),
        (2,'kept','k','{}', now()-interval '120 days', now()-interval '120 days'),
        (3,'recent','k','{}', now()-interval '10 days', now()-interval '10 days');
      insert into notifications(user_id, outbox_id, dedupe_key, kind, title_en, title_ar, delivery, email_status, created_at) values
        (gen_random_uuid(),1,'d1','k','t','','instant','not_requested', now()-interval '181 days'),
        (gen_random_uuid(),2,'d2','k','t','','instant','not_requested', now()-interval '120 days');
      insert into ai_usage(user_id, kind, request_key, status, started_at, input_chars) values
        (gen_random_uuid(),'assistant','r1','ok', now()-interval '13 months',1),
        (gen_random_uuid(),'assistant','r2','ok', now()-interval '11 months',1);
      insert into assistant_logs(user_id, ok, created_at) values
        (gen_random_uuid(), true, now()-interval '91 days'), (gen_random_uuid(), true, now()-interval '1 day');
      insert into radar_snapshots(operation, item_count, items, created_at)
        select 'import', 0, '[]', now()-make_interval(days => g) from generate_series(1,25) g;
    `);
    if (!r.ok) throw new Error(r.out);
  });

  test("dry run counts and deletes nothing", async () => {
    const r = await q(`select public.retention_prune(true)`);
    const c = JSON.parse(r.out);
    expect(c).toMatchObject({
      visitor_activity: 1,
      visitor_fingerprints: 1,
      rate_limits: 1,
      user_notifications: 1,
      notification_queue: 1,
      ai_usage: 1,
      assistant_logs: 1,
      radar_backups: 5,
    });
    expect(await count("radar_snapshots")).toBe(25);
  });

  test("visitors and signed-in users cannot run it", async () => {
    const r = await q(
      `select has_function_privilege('anon','public.retention_prune(boolean)','EXECUTE'),
        has_function_privilege('authenticated','public.retention_prune(boolean)','EXECUTE')`,
    );
    expect(r.out).toBe("f|f");
  });

  test("real run removes only records past the approved periods", async () => {
    const r = await q(`select public.retention_prune(false)`);
    expect(r.ok).toBe(true);
    expect(await count("radar_events")).toBe(1);
    expect(await count("radar_event_visitors")).toBe(1);
    expect(await count("api_rate_limits")).toBe(1);
    expect(await count("notifications")).toBe(1);
    expect(await count("notification_outbox where id in (2,3)")).toBe(2);
    expect(await count("notification_outbox")).toBe(2);
    expect(await count("ai_usage")).toBe(1);
    expect(await count("assistant_logs")).toBe(1);
    expect(await count("radar_snapshots")).toBe(20);
  });

  test("radar change history is never pruned", async () => {
    expect(await count("radar_change_events")).toBe(history);
  });
});
