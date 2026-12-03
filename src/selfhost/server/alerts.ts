/**
 * Tech Radar self-hosted: background loop (every 10 minutes, one replica at a time):
 * copies new backups off the server, and e-mails administrators at most once a day about
 * no backup in 26 hours, a failed restore test, a failed off-server copy, or a nearly full disk.
 */
import { asService, db } from "./db";
import { mailConfigured, sendMail } from "./mail";
import { runOffsiteCopy } from "./offsite";
import { status } from "./ops";

let started = false;

/** Sends one alert kind at most once a day; an alert that could not be sent is tried again. */
export async function alertOnce(kind: string, subject: string, text: string): Promise<boolean> {
  if (!mailConfigured()) return false;
  const admins = (await asService((tx) =>
    tx.unsafe(
      `select u.email from auth.users u join public.user_roles r on r.user_id = u.id
      where r.role = 'admin' and u.email is not null and (u.banned_until is null or u.banned_until < now())`,
    ),
  )) as unknown as { email: string }[];
  if (!admins.length) return false;
  const sql = db();
  const [r] = await sql.unsafe(
    `insert into selfhost.alerts_sent(kind, sent_at) values ($1, now())
     on conflict (kind) do update set sent_at = now() where selfhost.alerts_sent.sent_at < now() - interval '1 day'
     returning kind`,
    [kind],
  );
  if (!r) return false;
  try {
    await sendMail({
      to: [...new Set(admins.map((a) => a.email))],
      subject: `Tech Radar server: ${subject}`,
      text,
    });
    return true;
  } catch (e) {
    await sql.unsafe(`delete from selfhost.alerts_sent where kind = $1`, [kind]).catch(() => 0);
    console.error("[selfhost] alert mail failed:", e instanceof Error ? e.message : e);
    return false;
  }
}

export async function tick() {
  const conn = await db().reserve();
  const [lock] = await conn.unsafe(`select pg_try_advisory_lock(727013) as ok`);
  if (!(lock as unknown as { ok: boolean }).ok) {
    conn.release();
    return;
  }
  try {
    await runOffsiteCopy().catch(() => undefined);
    const s = await status();
    const site = process.env["SITE_URL"] ?? "";
    for (const w of s.warnings) {
      if (w.startsWith("No successful backup"))
        await alertOnce(
          "no-backup",
          "no recent backup",
          `${w}\n\nOpen ${site}/server-admin to check.`,
        );
      if (w.startsWith("The last restore test failed"))
        await alertOnce("restore-test", "restore test failed", `${w}\n\n${site}/server-admin`);
      if (w.startsWith("Less than 10%"))
        await alertOnce("disk", "disk almost full", `${w}\n\n${site}/server-admin`);
    }
    const failedCopy = (s.backups as unknown as { offsite_status: string | null }[]).some(
      (b) => b.offsite_status === "failed",
    );
    if (failedCopy)
      await alertOnce(
        "offsite",
        "off-server copy failed",
        `A backup could not be copied off the server.\n\n${site}/server-admin`,
      );
  } finally {
    await conn.unsafe(`select pg_advisory_unlock(727013)`).catch(() => undefined);
    conn.release();
  }
}

export function startBackground() {
  if (started || process.env["SELFHOST_BACKGROUND"] === "off") return;
  started = true;
  const run = () =>
    void tick().catch((e) =>
      console.error("[selfhost] background:", e instanceof Error ? e.message : e),
    );
  setTimeout(run, 60_000).unref?.();
  setInterval(run, 10 * 60_000).unref?.();
  // After the backup service restores a backup, this server restarts (Docker brings it back)
  // so the start script brings the restored database up to this version's migrations.
  const bootedAt = new Date();
  setInterval(() => {
    void db()
      .unsafe(
        `select 1 from selfhost.tasks where kind = 'restore' and status = 'done' and finished_at > $1 limit 1`,
        [bootedAt],
      )
      .then((rows) => {
        if (rows.length && process.env["RADAR_PLATFORM"] === "compose") {
          console.log("[selfhost] a backup was restored: restarting to update the database");
          process.exit(0);
        }
      })
      .catch(() => undefined);
  }, 15_000).unref?.();
}
