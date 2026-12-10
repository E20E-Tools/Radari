/**
 * Tech Radar self-hosted: server administration for administrators (/server-admin):
 * health, site address and HTTPS, backups (list, back up now, restore test, restore, delete,
 * download, upload), off-server copies, mail (SMTP) and certificate renewal.
 * The app never runs backups itself: it queues tasks in selfhost.tasks and the backup service
 * (its own container / CronJob) carries them out.
 */
import { randomBytes } from "node:crypto";
import { createReadStream, statfsSync, existsSync } from "node:fs";
import { mkdir, rename, stat, writeFile } from "node:fs/promises";
import { join, basename } from "node:path";
import { Readable } from "node:stream";
import { resolve4, resolve6 } from "node:dns/promises";
import type { Caller } from "../shared/spec";
import { asService, db } from "./db";
import { identify } from "./execute";
import { mailConfigured, sendMail } from "./mail";
import { decrypt, encrypt, readSignedValue, signValue } from "./tokens";
import { siteUrl } from "./auth";
import { runOffsiteCopy, offsiteSummary } from "./offsite";
import { demoStatus, removeDemo } from "./demo";

/* eslint-disable @typescript-eslint/no-explicit-any */
const json = (b: unknown, status = 200) =>
  // bigint columns (ids, sizes) arrive as BigInt; their values are far below 2^53.
  new Response(
    JSON.stringify(b, (_k, v) => (typeof v === "bigint" ? Number(v) : v)),
    { status, headers: { "content-type": "application/json", "cache-control": "no-store" } },
  );

export const backupDir = () => process.env["BACKUP_DIR"] ?? join(process.cwd(), "data", "backups");
export const platform = () => process.env["RADAR_PLATFORM"] ?? "compose";

// ------------------------------------------------------------------ settings (database, encrypted secrets)
export async function getSetting<T>(key: string): Promise<T | null> {
  const [r] = await db().unsafe(`select value from selfhost.settings where key = $1`, [key]);
  return r ? ((r as any).value as T) : null;
}
export async function putSetting(key: string, value: unknown) {
  await db().unsafe(
    `insert into selfhost.settings(key, value, updated_at) values ($1, $2::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [key, JSON.stringify(value)],
  );
}

const MAIL_KEYS = [
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "SMTP_PASSWORD",
  "SMTP_FROM",
  "SMTP_SECURE",
] as const;
/** Keys set in the environment at start win over the panel (shown as locked). */
const envLocked = new Set<string>(MAIL_KEYS.filter((k) => !!process.env[k]));
/** SITE_URL from .env as the server started (before a saved address replaces it). */
const BOOT_SITE_URL = process.env["SITE_URL"] ?? "";

/** Applies settings saved in the panel to this process (called at start and after a save). */
export async function applySavedSettings() {
  const mail = await getSetting<Record<string, string>>("mail").catch(() => null);
  if (mail) {
    for (const k of MAIL_KEYS) {
      if (envLocked.has(k)) continue;
      const v = k === "SMTP_PASSWORD" && mail[k] ? decrypt("settings", mail[k]) : mail[k];
      if (v) process.env[k] = v;
      else delete process.env[k];
    }
  }
  if (mailConfigured()) {
    // The app's own mail code checks these two; the SMTP bridge handles the requests.
    process.env["RESEND_API_KEY"] ||= "selfhost-smtp-bridge";
    process.env["COMMITTEE_FROM_EMAIL"] ||= process.env["SMTP_FROM"] ?? "";
  }
  const addr = await getSetting<{ current: string; env?: string; previous?: string[] }>(
    "address",
  ).catch(() => null);
  if (addr?.current && platform() === "compose") {
    if (addr.env !== undefined && BOOT_SITE_URL && addr.env !== BOOT_SITE_URL) {
      // .env changed after the address was saved (setup.sh --address): the new .env value wins.
      const previous = [
        ...new Set([addr.current, ...(addr.previous ?? [])].filter((x) => x !== BOOT_SITE_URL)),
      ].slice(0, 5);
      await putSetting("address", { current: BOOT_SITE_URL, previous, env: BOOT_SITE_URL });
    } else process.env["SITE_URL"] = addr.current;
  }
}

// ------------------------------------------------------------------ address / TLS
export async function addresses(): Promise<{
  current: string;
  pending?: string;
  previous: string[];
}> {
  const a = (await getSetting<{ current: string; pending?: string; previous?: string[] }>(
    "address",
  )) ?? {
    current: siteUrl(),
  };
  return {
    current: a.current || siteUrl(),
    ...(a.pending ? { pending: a.pending } : {}),
    previous: a.previous ?? [],
  };
}

/** Caddy asks before issuing a certificate: only names an administrator chose are approved. */
export async function tlsAllowed(url: URL): Promise<Response> {
  const d = (url.searchParams.get("domain") ?? "").toLowerCase();
  const a = await addresses().catch(
    () =>
      ({ current: siteUrl(), previous: [] as string[] }) as Awaited<ReturnType<typeof addresses>>,
  );
  const hosts = new Set(
    [a.current, a.pending, ...a.previous, process.env["INSTALL_ADDRESS"], siteUrl()]
      .filter((x): x is string => !!x)
      .map((x) => {
        try {
          return new URL(x.includes("://") ? x : `https://${x}`).hostname.toLowerCase();
        } catch {
          return "";
        }
      }),
  );
  return hosts.has(d) ? new Response("ok") : new Response("no", { status: 404 });
}

/** Old addresses redirect to the current one (only behind the bundled proxy). */
export async function redirectOldAddress(req: Request): Promise<Response | null> {
  if (platform() !== "compose" || process.env["BEHIND_OTHER_PROXY"] === "true") return null;
  const a = await addresses().catch(() => null);
  if (!a?.previous.length) return null;
  const host = new URL(req.url).host.toLowerCase();
  const cur = new URL(a.current);
  if (host === cur.host.toLowerCase()) return null;
  if (!a.previous.some((p) => new URL(p).host.toLowerCase() === host)) return null;
  const u = new URL(req.url);
  return new Response(null, {
    status: 307,
    headers: { location: `${cur.origin}${u.pathname}${u.search}`, "cache-control": "no-store" },
  });
}

async function resolves(host: string): Promise<string[]> {
  const out: string[] = [];
  await resolve4(host).then(
    (r) => out.push(...r),
    () => undefined,
  );
  await resolve6(host).then(
    (r) => out.push(...r),
    () => undefined,
  );
  return out;
}

// ------------------------------------------------------------------ admin check
async function requireAdmin(caller: Caller): Promise<string | null> {
  try {
    const who = await identify(caller);
    if (who.role !== "authenticated") return null;
    const uid = String(who.claims["sub"]);
    const [r] = await asService((tx) =>
      tx.unsafe(
        `select exists(select 1 from public.user_roles where user_id = $1::uuid and role = 'admin') and
              exists(select 1 from auth.sessions where id = $2::uuid and user_id = $1::uuid) as ok`,
        [uid, String(who.claims["session_id"] ?? "00000000-0000-0000-0000-000000000000")],
      ),
    );
    return (r as any)?.ok ? uid : null;
  } catch {
    return null;
  }
}

function diskFree(path: string): { free: number; total: number } | null {
  try {
    const s = statfsSync(existsSync(path) ? path : process.cwd());
    return { free: s.bavail * s.bsize, total: s.blocks * s.bsize };
  } catch {
    return null;
  }
}

export async function status() {
  const sql = db();
  const [dbInfo] = await sql.unsafe(
    `select pg_database_size(current_database())::bigint as size, version() as version`,
  );
  const backups = await sql.unsafe(
    `select id, file, bytes, sha256, kind, status, restore_test, restore_tested_at, offsite_status, offsite_at, detail, created_at
       from selfhost.backups where status <> 'deleted' order by created_at desc limit 60`,
  );
  const [lastVerifiedBackup] = await sql.unsafe(
    `select file, created_at, restore_tested_at from selfhost.backups
       where status = 'ok' and restore_test = 'passed' and restore_tested_at is not null
       order by restore_tested_at desc, id desc limit 1`,
  );
  const tasks = await sql.unsafe(
    `select id, kind, arg, status, detail, created_at, finished_at from selfhost.tasks order by id desc limit 15`,
  );
  const a = await addresses();
  const last = (backups as any[]).find((b) => b.status === "ok");
  const warnings: string[] = [];
  if (!a.current.startsWith("https://")) warnings.push("The site is not using HTTPS.");
  if (
    platform() === "compose" &&
    (!last || Date.now() - new Date(last.created_at).getTime() > 26 * 3600_000)
  )
    warnings.push("No successful backup in the last 26 hours.");
  const disk = diskFree(backupDir());
  if (disk && disk.total && disk.free / disk.total < 0.1)
    warnings.push("Less than 10% disk space is free.");
  const lastTest = (backups as any[]).find((b) => b.restore_test);
  if (lastTest?.restore_test === "failed") warnings.push("The last restore test failed.");
  return {
    version: process.env["SELFHOST_VERSION"] ?? "dev",
    upstream: process.env["UPSTREAM_COMMIT"] ?? "",
    platform: platform(),
    address: a,
    database: {
      size: Number((dbInfo as any).size),
      version: String((dbInfo as any).version)
        .split(" ")
        .slice(0, 2)
        .join(" "),
    },
    disk,
    mail: {
      configured: mailConfigured(),
      host: process.env["SMTP_HOST"] ?? "",
      port: process.env["SMTP_PORT"] ?? "",
      user: process.env["SMTP_USER"] ?? "",
      from: process.env["SMTP_FROM"] ?? "",
      locked: [...envLocked],
    },
    offsite: await offsiteSummary(),
    demo: await demoStatus().catch(() => ({ count: 0 })),
    backups,
    lastVerifiedBackup: lastVerifiedBackup ?? null,
    tasks,
    warnings,
    manages:
      platform() === "compose" ? ["address", "https", "backups", "updates"] : ["backups-history"],
  };
}

/**
 * "New SSL certificate": writes the site's host name to the control folder shared only with
 * Caddy, then stops Caddy through its admin socket there; Docker restarts it and its start
 * script deletes that stored certificate first, so Caddy requests a new one. The app never
 * reads Caddy's data (private keys stay in Caddy's volume).
 */
async function renewCertificate(): Promise<{ ok: boolean; error?: string }> {
  const control = process.env["CADDY_CONTROL_DIR"] ?? "/control";
  const socket = join(control, "admin.sock");
  if (!existsSync(socket))
    return { ok: false, error: "The bundled web server (Caddy) is not reachable." };
  const host = new URL(siteUrl()).hostname;
  if (!/^[A-Za-z0-9.-]+$/.test(host))
    return { ok: false, error: "The site address has no host name." };
  await writeFile(
    join(control, "renew"),
    `${host}
`,
    { flag: "a" },
  );
  const { request } = await import("node:http");
  return new Promise((resolve) => {
    // Over a unix socket Caddy's admin API accepts only the Host values "", 127.0.0.1 and ::1.
    const r = request(
      { socketPath: socket, path: "/stop", method: "POST", headers: { host: "127.0.0.1" } },
      (res) => {
        res.resume();
        const ok = (res.statusCode ?? 500) < 400;
        resolve(
          ok
            ? { ok }
            : { ok, error: `The web server refused the request (HTTP ${res.statusCode}).` },
        );
      },
    );
    // Caddy may close the connection while it stops: the request still did its job.
    r.on("error", () => resolve({ ok: true }));
    r.end();
  });
}

const TASKS = new Set([
  "backup",
  "restore-test",
  "restore",
  "delete",
  "renew-certificate",
  "offsite-copy",
]);

export async function opsApi(op: string, req: Request, caller: Caller): Promise<Response> {
  const uid = await requireAdmin(caller);
  if (!uid) return json({ error: "Administrators only" }, 403);
  const sql = db();
  if (op === "status") return json(await status());

  if (op === "upload") {
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof Blob) || file.size < 5) return json({ error: "No file" }, 400);
    // A backup is a tar archive (database.dump + storage.tar.gz); "ustar" sits at offset 257.
    const head = Buffer.from(await file.slice(257, 262).arrayBuffer()).toString("latin1");
    if (head !== "ustar")
      return json({ error: "This is not a Tech Radar backup file (.tar)." }, 400);
    // The app cannot write the backups folder: it hands the file to the backup service, which
    // checks it and adds it to the list.
    const incoming = process.env["BACKUP_INCOMING"] || backupDir();
    await mkdir(incoming, { recursive: true });
    const name = `uploaded-${randomBytes(8).toString("hex")}.tar`;
    const tmp = join(incoming, `.${name}.part`);
    await writeFile(tmp, Buffer.from(await file.arrayBuffer()));
    await rename(tmp, join(incoming, name));
    const [t] = await sql.unsafe(
      `insert into selfhost.tasks(kind, arg, requested_by) values ('import', $1, $2::uuid) returning id`,
      [name, uid],
    );
    return json({ ok: true, id: (t as any).id });
  }

  let body: Record<string, any> = {};
  try {
    body = (await req.json()) as Record<string, any>;
  } catch {
    /* empty */
  }

  if (op === "task") {
    const kind = String(body["kind"] ?? "");
    if (!TASKS.has(kind)) return json({ error: "Unknown task" }, 400);
    if (platform() !== "compose" && kind !== "offsite-copy")
      return json(
        { error: "On this platform backups and certificates are managed by the platform." },
        400,
      );
    const arg = body["arg"] === undefined ? null : String(body["arg"]);
    if (["restore", "restore-test", "delete"].includes(kind)) {
      const [b] = await sql.unsafe(
        `select 1 from selfhost.backups where file = $1 and status = 'ok'`,
        [arg],
      );
      if (!b) return json({ error: "Unknown backup" }, 400);
      if (kind === "restore" && body["confirm"] !== "RESTORE")
        return json({ error: "Type RESTORE to confirm." }, 400);
    }
    if (kind === "offsite-copy") {
      void runOffsiteCopy(arg).catch(() => undefined);
      return json({ ok: true });
    }
    if (kind === "renew-certificate") {
      const r = await renewCertificate();
      return r.ok ? json({ ok: true }) : json({ error: r.error }, 400);
    }
    const [t] = await sql.unsafe(
      `insert into selfhost.tasks(kind, arg, requested_by) values ($1, $2, $3::uuid) returning id`,
      [kind, arg, uid],
    );
    return json({ ok: true, id: (t as any).id });
  }

  if (op === "demo-remove") {
    if (body["confirm"] !== "REMOVE") return json({ error: "Type REMOVE to confirm." }, 400);
    return json({ ok: true, ...(await removeDemo()) });
  }

  if (op === "download-link") {
    const file = basename(String(body["file"] ?? ""));
    const [b] = await sql.unsafe(
      `select 1 from selfhost.backups where file = $1 and status = 'ok'`,
      [file],
    );
    if (!b) return json({ error: "Unknown backup" }, 400);
    const token = signValue("backup-download", {
      f: file,
      exp: Math.floor(Date.now() / 1000) + 600,
    });
    return json({ url: `/_selfhost/v1/backup-download?token=${encodeURIComponent(token)}` });
  }

  if (op === "address") {
    if (platform() !== "compose")
      return json({ error: "The address is managed by the platform (ingress / route)." }, 400);
    const raw = String(body["address"] ?? "")
      .trim()
      .toLowerCase()
      .replace(/\/+$/, "");
    let next: URL;
    try {
      next = new URL(raw.includes("://") ? raw : `https://${raw}`);
    } catch {
      return json({ error: "Enter a host name such as radar.example.com" }, 400);
    }
    if (
      next.pathname !== "/" ||
      next.search ||
      next.username ||
      !/^[a-z0-9.-]+$/.test(next.hostname)
    )
      return json({ error: "Enter a host name only, such as radar.example.com" }, 400);
    const ips = await resolves(next.hostname);
    if (!ips.length && body["force"] !== true)
      return json(
        {
          error: `${next.hostname} does not resolve yet. Create its DNS record first.`,
          needsForce: true,
        },
        400,
      );
    const a = await addresses();
    const target = `${next.protocol}//${next.host}`;
    if (body["stage"] === "pending") {
      const saved = await getSetting<{ env?: string }>("address");
      await putSetting("address", {
        ...a,
        pending: target,
        ...(saved?.env !== undefined ? { env: saved.env } : {}),
      });
      return json({ ok: true, pending: target });
    }
    const previous = [
      ...new Set([a.current, ...a.previous].filter((x) => x && x !== target)),
    ].slice(0, 5);
    await putSetting("address", { current: target, previous, env: BOOT_SITE_URL });
    process.env["SITE_URL"] = target;
    return json({ ok: true, current: target, ips });
  }

  if (op === "mail") {
    const locked = MAIL_KEYS.filter((k) => envLocked.has(k));
    const prev = (await getSetting<Record<string, string>>("mail")) ?? {};
    const next: Record<string, string> = {};
    for (const k of MAIL_KEYS) {
      const v = body[k];
      if (k === "SMTP_PASSWORD") {
        if (typeof v === "string" && v) next[k] = encrypt("settings", v);
        else if (prev[k] && v !== null) next[k] = prev[k];
      } else if (typeof v === "string") next[k] = v.trim();
    }
    await putSetting("mail", next);
    await applySavedSettings();
    return json({ ok: true, locked });
  }

  if (op === "mail-test") {
    const [u] = await sql.unsafe(`select email from auth.users where id = $1::uuid`, [uid]);
    try {
      await sendMail({
        to: [(u as any).email],
        subject: "Tech Radar test message",
        text: "Mail from your Tech Radar server works.",
      });
      return json({ ok: true });
    } catch (e) {
      return json({ error: `Sending failed: ${e instanceof Error ? e.message : e}` }, 400);
    }
  }

  if (op === "offsite") {
    const { saveOffsite } = await import("./offsite");
    return json(await saveOffsite(body));
  }
  return json({ error: "Unknown operation" }, 404);
}

export async function serveBackupDownload(url: URL): Promise<Response> {
  const t = readSignedValue<{ f: string; exp: number }>(
    "backup-download",
    url.searchParams.get("token") ?? "",
  );
  if (!t || t.exp * 1000 < Date.now()) return new Response("Link expired", { status: 400 });
  const path = join(backupDir(), basename(t.f));
  const s = await stat(path).catch(() => null);
  if (!s) return new Response("Not found", { status: 404 });
  return new Response(Readable.toWeb(createReadStream(path)) as unknown as ReadableStream, {
    headers: {
      "content-type": "application/octet-stream",
      "content-length": String(s.size),
      "content-disposition": `attachment; filename="${basename(t.f)}"`,
      "cache-control": "no-store",
    },
  });
}

// ------------------------------------------------------------------ admin page
export async function adminPage(req: Request): Promise<Response> {
  const nonce = randomBytes(16).toString("base64");
  const { ADMIN_HTML } = await import("./ops-page");
  void req;
  return new Response(ADMIN_HTML.replaceAll("%NONCE%", nonce), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": `default-src 'self'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
    },
  });
}
