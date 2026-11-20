// Retention alignment (applied live as drizzle/migrations/0093_retention_alignment.sql). Disposable database only;
// the runner loads 0047 then 0093 for this file alone. Nothing here reaches a hosted backend.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDisposableDatabase } from "../../scripts/disposable-db";

if (!isDisposableDatabase(process.env)) throw new Error("disposable_database_required");

async function q(sql: string) {
  const p = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", sql], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  if (code !== 0) throw new Error(err);
  return out.trim();
}

const HASH = (c: string) => c.repeat(64);
const seed = `
  truncate api_rate_limits, radar_event_limits, notifications, notification_outbox cascade;
  insert into api_rate_limits(client_hash, endpoint, window_start, request_count, limited_count) values
    ('${HASH("a")}', 'feed', now() - interval '8 days', 3, 0),
    ('${HASH("b")}', 'feed', now() - interval '8 days', 99, 4),
    ('${HASH("c")}', 'feed', now() - interval '2 days', 3, 0),
    ('${HASH("d")}', 'feed', now() - interval '2 days', 99, 2);`;

describe("retention alignment candidate", () => {
  test("rate rows: 7 days, limited windows kept; preview equals real deletion", async () => {
    await q(seed);
    const preview = JSON.parse(await q("select public.retention_prune(true)"));
    const real = JSON.parse(await q("select public.retention_prune(false)"));
    expect(preview.rate_limits).toBe(1);
    expect(real.rate_limits).toBe(preview.rate_limits);
    expect(
      await q(
        "select string_agg(left(client_hash,1),'' order by client_hash) from api_rate_limits",
      ),
    ).toBe("bcd");
  });

  test("api_rate_hit opportunistic prune keeps 2-day and limited windows", async () => {
    await q(seed);
    // Deterministic seed; 400 calls make the 2 % prune branch run several times.
    await q(
      `select setseed(0.42); select count(public.api_rate_hit('${HASH("e")}', 'probe', 'api_key')) from generate_series(1,400);`,
    );
    expect(
      await q(
        "select string_agg(left(client_hash,1),'' order by client_hash) from api_rate_limits",
      ),
    ).toBe("bcde");
  });

  test("notification queue preview equals real deletion", async () => {
    await q(`
      truncate notifications, notification_outbox cascade;
      insert into notification_outbox(event_key, kind, processed_at)
        select 'retention-test-' || g, 'test', now() - interval '100 days' from generate_series(1,3) g;`);
    const ids = (
      await q("select string_agg(id::text, ',' order by id) from notification_outbox")
    ).split(",");
    // One old (deletable) reference and one recent (protecting) reference.
    await q(`insert into notifications(user_id, outbox_id, dedupe_key, kind, title_en, title_ar, created_at) values
      (gen_random_uuid(), ${ids[0]}, 'retention-old', 'test', 't', '', now() - interval '200 days'),
      (gen_random_uuid(), ${ids[1]}, 'retention-new', 'test', 't', '', now() - interval '1 day');`);
    const preview = JSON.parse(await q("select public.retention_prune(true)"));
    const real = JSON.parse(await q("select public.retention_prune(false)"));
    expect(preview.notification_queue).toBe(2);
    expect(real.notification_queue).toBe(preview.notification_queue);
    expect(await q("select string_agg(id::text, ',') from notification_outbox")).toBe(ids[1]);
  });

  test("candidate rules match the documented cleanup script", () => {
    const root = join(import.meta.dir, "../..");
    const script = readFileSync(join(root, "scripts/data-cleanup-dryrun.sql"), "utf8");
    const candidate = readFileSync(
      join(root, "drizzle/migrations/0093_retention_alignment.sql"),
      "utf8",
    );
    const rule = "window_start < now() - interval '7 days' AND limited_count = 0";
    expect(script).toContain(rule);
    expect(candidate.split(rule).length - 1).toBe(3);
    expect(candidate).not.toContain("interval '1 day'");
  });

  test("execution stays service-only", async () => {
    expect(
      await q(
        "select has_function_privilege('anon','public.api_rate_hit(text,text,text)','execute')",
      ),
    ).toBe("f");
    expect(
      await q(
        "select has_function_privilege('authenticated','public.retention_prune(boolean)','execute')",
      ),
    ).toBe("f");
  });
});
