/**
 * Tech Radar self-hosted: uploaded files. Each file has a row in storage.objects, written and read
 * as the caller so the app's file policies decide access; the bytes live on the uploads volume
 * (STORAGE_DIR) under the row's id, never under a user-chosen path.
 */
import { mkdir, readFile, rename, rm, writeFile, copyFile } from "node:fs/promises";
import { join } from "node:path";
import type { AuthReply } from "../client/transport";
import type { Caller } from "../shared/spec";
import { asService } from "./db";
import { asIdentity, identify, pgError } from "./execute";
import { readSignedValue, signValue } from "./tokens";
import { SELFHOST_PREFIX } from "../shared/spec";

/* eslint-disable @typescript-eslint/no-explicit-any */
const dir = () => process.env["STORAGE_DIR"] ?? join(process.cwd(), "data", "uploads");
const ok = (data: unknown, status = 200): AuthReply => ({ data, error: null, status });
const err = (status: number, error: string): AuthReply => ({ data: null, error, status });

function validBucket(b: unknown): b is string {
  return typeof b === "string" && /^[a-z0-9][a-z0-9_-]{0,62}$/.test(b);
}
function validName(n: unknown): n is string {
  return (
    typeof n === "string" &&
    n.length > 0 &&
    n.length <= 1024 &&
    !n.startsWith("/") &&
    !/(^|\/)\.\.?(\/|$)|\\/.test(n) &&
    !n.includes("\u0000")
  );
}
const fileOf = (bucket: string, id: string) => join(dir(), bucket, id);

export async function storageOp(
  op: string,
  body: Record<string, unknown>,
  caller: Caller,
  file?: Blob,
): Promise<AuthReply> {
  try {
    const who = await identify(caller);
    const bucket = body["bucket"];
    if (op === "buckets")
      return ok(
        await asIdentity(who, (tx) =>
          tx.unsafe(`select id, name, public, created_at, updated_at from storage.buckets`),
        ),
      );
    if (!validBucket(bucket)) return err(400, "Invalid bucket");

    if (op === "upload") {
      const name = body["path"];
      if (!validName(name) || !file) return err(400, "Invalid key");
      const [b] = await asService((tx) =>
        tx.unsafe(`select file_size_limit, allowed_mime_types from storage.buckets where id = $1`, [
          bucket,
        ]),
      );
      if (!b) return err(404, "Bucket not found");
      const type = String(body["contentType"] ?? file.type ?? "application/octet-stream")
        .split(";")[0]!
        .trim();
      const limit = (b as any).file_size_limit as number | null;
      if (limit && file.size > Number(limit))
        return err(413, "The object exceeded the maximum allowed size");
      const allowed = (b as any).allowed_mime_types as string[] | null;
      if (allowed?.length && !allowed.includes(type))
        return err(415, `mime type ${type} is not supported`);
      const bytes = Buffer.from(await file.arrayBuffer());
      const meta = JSON.stringify({
        size: bytes.length,
        mimetype: type,
        cacheControl: "max-age=3600",
      });
      const owner = who.role === "authenticated" ? String(who.claims["sub"]) : null;
      const row = await asIdentity(who, async (tx) => {
        const [r] = body["upsert"]
          ? await tx.unsafe(
              `insert into storage.objects(bucket_id, name, owner, owner_id, metadata) values ($1, $2, $3::uuid, $3, $4::jsonb)
               on conflict (bucket_id, name) do update set metadata = excluded.metadata, updated_at = now() returning id`,
              [bucket, name, owner, meta],
            )
          : await tx.unsafe(
              `insert into storage.objects(bucket_id, name, owner, owner_id, metadata) values ($1, $2, $3::uuid, $3, $4::jsonb) returning id`,
              [bucket, name, owner, meta],
            );
        await mkdir(join(dir(), bucket), { recursive: true });
        const tmp = `${fileOf(bucket, (r as any).id)}.part`;
        await writeFile(tmp, bytes);
        await rename(tmp, fileOf(bucket, (r as any).id));
        return r as any;
      });
      return ok({
        id: row.id,
        path: name,
        fullPath: `${bucket}/${name}`,
        Key: `${bucket}/${name}`,
      });
    }

    if (op === "download") {
      const name = body["path"];
      if (!validName(name)) return err(400, "Invalid key");
      const rows = await asIdentity(who, (tx) =>
        tx.unsafe(`select id, metadata from storage.objects where bucket_id = $1 and name = $2`, [
          bucket,
          name,
        ]),
      );
      const r = rows[0] as any;
      if (!r) return err(404, "Object not found");
      const bytes = await readFile(fileOf(bucket, r.id));
      return ok(new Blob([bytes], { type: r.metadata?.mimetype ?? "application/octet-stream" }));
    }

    if (op === "list") {
      const prefix = String(body["prefix"] ?? "").replace(/\/+$/, "");
      const limit = Math.min(1000, Math.max(1, Number(body["limit"] ?? 100)));
      const offset = Math.max(0, Number(body["offset"] ?? 0));
      const search = typeof body["search"] === "string" ? body["search"] : "";
      const base = prefix ? `${prefix}/` : "";
      const rows = await asIdentity(who, (tx) =>
        tx.unsafe(
          `with o as (
             select id, name, metadata, created_at, updated_at, last_accessed_at,
                    split_part(substr(name, length($2) + 1), '/', 1) as part,
                    position('/' in substr(name, length($2) + 1)) > 0 as is_folder
               from storage.objects where bucket_id = $1 and starts_with(name, $2))
           select distinct on (part) part as name,
                  case when is_folder then null else id end as id,
                  case when is_folder then null else metadata end as metadata,
                  case when is_folder then null else created_at end as created_at,
                  case when is_folder then null else updated_at end as updated_at,
                  case when is_folder then null else last_accessed_at end as last_accessed_at
             from o where ($3 = '' or part ilike '%' || $3 || '%')
            order by part limit $4 offset $5`,
          [bucket, base, search, limit, offset],
        ),
      );
      return ok(rows);
    }

    if (op === "remove") {
      const paths = (Array.isArray(body["paths"]) ? body["paths"] : []).filter(validName);
      const rows = await asIdentity(who, (tx) =>
        tx.unsafe(
          `delete from storage.objects where bucket_id = $1 and name = any($2::text[]) returning id, name, bucket_id, metadata`,
          [bucket, paths],
        ),
      );
      for (const r of rows as any[]) await rm(fileOf(bucket, r.id), { force: true });
      return ok(rows);
    }

    if (op === "move" || op === "copy") {
      const from = body["from"];
      const to = body["to"];
      if (!validName(from) || !validName(to)) return err(400, "Invalid key");
      const res = await asIdentity(who, async (tx) => {
        if (op === "move") {
          const [r] = await tx.unsafe(
            `update storage.objects set name = $3, updated_at = now() where bucket_id = $1 and name = $2 returning id`,
            [bucket, from, to],
          );
          return r;
        }
        const [src] = await tx.unsafe(
          `select id, metadata from storage.objects where bucket_id = $1 and name = $2`,
          [bucket, from],
        );
        if (!src) return undefined;
        const [r] = await tx.unsafe(
          `insert into storage.objects(bucket_id, name, owner, owner_id, metadata) values ($1, $2, $3::uuid, $3, $4::jsonb) returning id`,
          [
            bucket,
            to,
            who.role === "authenticated" ? String(who.claims["sub"]) : null,
            JSON.stringify((src as any).metadata),
          ],
        );
        await copyFile(fileOf(bucket, (src as any).id), fileOf(bucket, (r as any).id));
        return r;
      });
      return res ? ok({ message: "Successfully moved", path: to }) : err(404, "Object not found");
    }

    if (op === "sign") {
      const name = body["path"];
      if (!validName(name)) return err(400, "Invalid key");
      // The caller must be able to read the file now; the link then works for its lifetime.
      const rows = await asIdentity(who, (tx) =>
        tx.unsafe(`select id from storage.objects where bucket_id = $1 and name = $2`, [
          bucket,
          name,
        ]),
      );
      if (!rows.length) return err(404, "Object not found");
      const exp =
        Math.floor(Date.now() / 1000) +
        Math.min(7 * 86400, Math.max(1, Number(body["expiresIn"] ?? 60)));
      const dl = body["download"];
      const token = signValue("file-link", {
        b: bucket,
        n: name,
        exp,
        d: dl === true ? 1 : typeof dl === "string" ? dl : 0,
      });
      return ok({
        signedUrl: `${SELFHOST_PREFIX}/storage/signed?token=${encodeURIComponent(token)}`,
      });
    }
    return err(404, "Unknown storage operation");
  } catch (e) {
    const { status, error } = pgError(e);
    return err(
      status === 400 && error.code === "42501" ? 403 : status,
      error.code === "42501" ? "new row violates row-level security policy" : error.message,
    );
  }
}

function contentDisposition(kind: "inline" | "attachment", name: string) {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/** GET /_selfhost/v1/storage/signed?token=… — serves a file from a signed link. */
export async function serveSigned(url: URL): Promise<Response> {
  const t = readSignedValue<{ b: string; n: string; exp: number; d: number | string }>(
    "file-link",
    url.searchParams.get("token") ?? "",
  );
  if (!t || t.exp * 1000 < Date.now()) return new Response("Link expired", { status: 400 });
  // The signed token is the permission; the row is read with the service role.
  const [r] = await asService((tx) =>
    tx.unsafe(`select id, metadata from storage.objects where bucket_id = $1 and name = $2`, [
      t.b,
      t.n,
    ]),
  );
  if (!r) return new Response("Not found", { status: 404 });
  const bytes = await readFile(fileOf(t.b, (r as any).id));
  const name = typeof t.d === "string" ? t.d : t.n.split("/").pop()!;
  return new Response(bytes, {
    headers: {
      "content-type": t.d
        ? "application/octet-stream"
        : ((r as any).metadata?.mimetype ?? "application/octet-stream"),
      "content-disposition": contentDisposition(t.d ? "attachment" : "inline", name),
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "cache-control": "private, no-store",
    },
  });
}

/** GET /_selfhost/v1/storage/public/<bucket>/<path> — only for buckets marked public. */
export async function servePublic(bucket: string, name: string): Promise<Response> {
  if (!validBucket(bucket) || !validName(name)) return new Response("Not found", { status: 404 });
  const [r] = await asService((tx) =>
    tx.unsafe(
      `select o.id, o.metadata from storage.objects o join storage.buckets b on b.id = o.bucket_id where b.public and o.bucket_id = $1 and o.name = $2`,
      [bucket, name],
    ),
  );
  if (!r) return new Response("Not found", { status: 404 });
  return new Response(await readFile(fileOf(bucket, (r as any).id)), {
    headers: {
      "content-type": (r as any).metadata?.mimetype ?? "application/octet-stream",
      "x-content-type-options": "nosniff",
      "cache-control": "public, max-age=3600",
    },
  });
}
