/**
 * Tech Radar self-hosted: copies of backups on another machine. S3 / SFTP / WebDAV / SMB run
 * through the rclone binary in the app image, as a child process that gets only its own
 * configuration in its environment (never the app's), arguments without a shell, and
 * passwords in rclone's obscured form. "folder" copies to a mounted folder (NFS or a second disk,
 * see selfhost/scripts/mount-offsite.sh) and refuses a folder on the backups' own disk.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { db } from "./db";
import { decrypt, encrypt } from "./tokens";
import { backupDir, getSetting, putSetting } from "./ops";
import { encryptTo } from "../../../selfhost/scripts/backup-crypt.mjs";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Kind = "s3" | "sftp" | "webdav" | "smb" | "folder";
interface Offsite {
  type: Kind;
  path: string;
  // s3
  endpoint?: string;
  region?: string;
  bucket?: string;
  accessKey?: string;
  secretKey?: string; // sealed
  // sftp / webdav / smb
  host?: string;
  port?: string;
  user?: string;
  password?: string; // sealed
  url?: string;
  knownHosts?: string;
  fingerprint?: string;
}

const SECRET_FIELDS = ["secretKey", "password"] as const;

export async function offsiteSummary() {
  const o = await getSetting<Offsite>("offsite").catch(() => null);
  const encrypted = Boolean(process.env["BACKUP_PUBLIC_KEY"]?.trim());
  if (!o) return { configured: false, encrypted };
  const out: Record<string, unknown> = { configured: true, encrypted };
  for (const [k, v] of Object.entries(o))
    if (!(SECRET_FIELDS as readonly string[]).includes(k)) out[k] = v;
  return out;
}

function fingerprintOf(o: Offsite) {
  const { secretKey: _s, password: _p, ...rest } = o;
  return createHash("sha256").update(JSON.stringify(rest)).digest("hex").slice(0, 16);
}

export async function saveOffsite(body: Record<string, any>) {
  if (body["type"] === "none") {
    await db().unsafe(`delete from selfhost.settings where key = 'offsite'`);
    return { ok: true };
  }
  const type = body["type"] as Kind;
  if (!["s3", "sftp", "webdav", "smb", "folder"].includes(type))
    return { error: "Choose a destination type." };
  const prev = (await getSetting<Offsite>("offsite")) ?? ({} as Offsite);
  const o: Offsite = {
    type,
    path: String(body["path"] ?? "tech-radar-backups").replace(/^\/+/, ""),
  };
  for (const k of [
    "endpoint",
    "region",
    "bucket",
    "accessKey",
    "host",
    "port",
    "user",
    "url",
    "knownHosts",
  ] as const) {
    if (typeof body[k] === "string" && body[k]) o[k] = body[k].trim();
  }
  for (const k of SECRET_FIELDS) {
    if (typeof body[k] === "string" && body[k]) o[k] = encrypt("settings", body[k]);
    else if (prev.type === type && prev[k]) o[k] = prev[k];
  }
  if (type === "folder") {
    const problem = await folderProblem();
    if (problem) return { error: problem };
  }
  const fp = fingerprintOf(o);
  o.fingerprint = fp;
  if (prev.fingerprint !== fp)
    await db().unsafe(`update selfhost.backups set offsite_status = null, offsite_at = null`);
  await putSetting("offsite", o);
  return { ok: true };
}

const offsiteDir = () => process.env["OFFSITE_DIR"] ?? "/offsite";

/** Why the mounted folder cannot take copies now, or null. Checked when saving and before each copy:
 * a share that did not mount at boot leaves the empty folder under it, on the system disk. */
async function folderProblem(): Promise<string | null> {
  const dir = offsiteDir();
  // A file server that is gone can keep file calls waiting: answer after 20 seconds regardless.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<string>((resolve) => {
    timer = setTimeout(
      () => resolve(`The off-server share at ${dir} does not answer; check the file server.`),
      20_000,
    );
  });
  try {
    return await Promise.race([late, checkFolder(dir)]);
  } finally {
    clearTimeout(timer);
  }
}

async function checkFolder(dir: string): Promise<string | null> {
  const [a, b, unmounted] = await Promise.all([
    stat(dir).catch(() => null),
    stat(backupDir()).catch(() => null),
    // mount-offsite.sh leaves this file in the folder under the mount: seen only when unmounted.
    // A folder the app may not look into (EACCES) is treated the same way: that is the folder under
    // the mount point when its owner is not user 1000, so the disk is not mounted.
    stat(join(dir, ".not-mounted")).then(
      () => true,
      (e: NodeJS.ErrnoException) => e.code !== "ENOENT",
    ),
  ]);
  if (!a || unmounted)
    return `The off-server disk or share is not mounted at ${dir}. Mount it (sudo mount -a), then run selfhost/scripts/mount-offsite.sh on the server.`;
  if (b && a.dev === b.dev)
    return "That folder is on the same disk as the backups; choose another disk or server.";
  return null;
}

function run(
  args: string[],
  env: Record<string, string>,
  input?: string,
): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    // No configuration file (everything comes from the environment) and no notices, so the
    // stored failure detail is the error itself.
    const p = spawn(process.env["RCLONE_BIN"] ?? "rclone", ["--config", "", "-q", ...args], {
      env: {
        PATH: process.env["PATH"] ?? "/usr/bin:/bin",
        HOME: tmpdir(),
        ...(process.env["SystemRoot"] ? { SystemRoot: process.env["SystemRoot"] } : {}),
        ...env,
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("error", (e) => resolve({ code: 127, out: e.message }));
    p.on("close", (code) => resolve({ code: code ?? 1, out: out.slice(-2000) }));
    if (input !== undefined) p.stdin.end(input);
    else p.stdin.end();
  });
}

async function obscure(secret: string): Promise<string> {
  const r = await run(["obscure", "-"], {}, secret);
  if (r.code !== 0) throw new Error("rclone is not available");
  return r.out.trim();
}

async function rcloneEnv(o: Offsite): Promise<Record<string, string>> {
  const e: Record<string, string> = { RCLONE_CONFIG_OFFSITE_TYPE: o.type };
  const set = (k: string, v: string | undefined) => {
    if (v) e[`RCLONE_CONFIG_OFFSITE_${k}`] = v;
  };
  if (o.type === "s3") {
    set("PROVIDER", o.endpoint ? "Other" : "AWS");
    set("ENDPOINT", o.endpoint);
    set("REGION", o.region);
    set("ACCESS_KEY_ID", o.accessKey);
    set("SECRET_ACCESS_KEY", o.secretKey ? decrypt("settings", o.secretKey) : undefined);
    set("NO_CHECK_BUCKET", "true");
  } else if (o.type === "sftp" || o.type === "smb") {
    set("HOST", o.host);
    set("PORT", o.port);
    set("USER", o.user);
    set("PASS", o.password ? await obscure(decrypt("settings", o.password)) : undefined);
    if (o.type === "sftp" && o.knownHosts) {
      const file = join(tmpdir(), `known_hosts_${o.fingerprint ?? "x"}`);
      await (
        await import("node:fs/promises")
      ).writeFile(file, o.knownHosts + "\n", { mode: 0o600 });
      set("KNOWN_HOSTS_FILE", file);
    }
  } else if (o.type === "webdav") {
    set("URL", o.url);
    set("VENDOR", "other");
    set("USER", o.user);
    set("PASS", o.password ? await obscure(decrypt("settings", o.password)) : undefined);
  }
  return e;
}

/** Copies one backup (or every backup not yet copied) to the configured destination. */
export async function runOffsiteCopy(file?: string | null): Promise<void> {
  const o = await getSetting<Offsite>("offsite");
  if (!o) return;
  const rows = (await db().unsafe(
    file
      ? `select file from selfhost.backups where status = 'ok' and file = $1`
      : `select file from selfhost.backups where status = 'ok' and offsite_status is distinct from 'copied' order by created_at limit 20`,
    file ? [file] : [],
  )) as unknown as { file: string }[];
  // With BACKUP_PUBLIC_KEY only an encrypted copy (FILE.tar.enc) leaves the server.
  const publicKey = process.env["BACKUP_PUBLIC_KEY"]?.trim();
  for (const r of rows) {
    const name = publicKey ? `${r.file}.enc` : r.file;
    const enc = join(tmpdir(), `radar-offsite-${process.pid}-${name}`);
    let src = join(backupDir(), r.file);
    let result: { code: number; out: string } = { code: 0, out: "" };
    if (publicKey) {
      try {
        await encryptTo(src, enc, publicKey);
        src = enc;
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        result = { code: 1, out: `encryption failed: ${why}` };
      }
    }
    if (result.code !== 0) {
      // The encryption error is recorded below; nothing is copied.
    } else if (o.type === "folder") {
      try {
        const problem = await folderProblem();
        if (problem) throw new Error(problem);
        await mkdir(join(offsiteDir(), o.path), { recursive: true });
        await copyFile(src, join(offsiteDir(), o.path, name));
        result = { code: 0, out: "" };
      } catch (e) {
        result = { code: 1, out: e instanceof Error ? e.message : String(e) };
      }
    } else {
      const dest =
        o.type === "s3" ? `offsite:${o.bucket}/${o.path}/${name}` : `offsite:${o.path}/${name}`;
      result = await run(
        ["copyto", "--retries", "3", "--low-level-retries", "5", src, dest],
        await rcloneEnv(o),
      );
    }
    if (publicKey) await rm(enc, { force: true });
    let detail = result.out.trim().slice(-500);
    // rclone's SMB path starts with the share name; say so instead of only quoting the server.
    if (o.type === "smb" && /share name cannot be found/i.test(result.out))
      detail = `No share "${o.path.split("/")[0]}" on ${o.host}: Folder must start with the share name (share/folder). ${detail}`;
    await db().unsafe(
      `update selfhost.backups set offsite_status = $2, offsite_at = now(), detail = case when $2 = 'failed' then $3 else null end where file = $1`,
      [r.file, result.code === 0 ? "copied" : "failed", detail.slice(0, 700)],
    );
  }
}
