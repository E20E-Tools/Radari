/** Tech Radar self-hosted: the supabase-js `storage` methods the app uses, backed by the app server. */
import { SELFHOST_PREFIX } from "../shared/spec";
import type { Transport } from "./transport";

class StorageError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "StorageApiError";
    this.status = status;
  }
}

export class BucketApi {
  constructor(
    private readonly t: Transport,
    private readonly bucket: string,
    private readonly token: () => Promise<string | undefined>,
  ) {}

  private async call(op: string, body: Record<string, unknown>, file?: Blob) {
    const r = await this.t.storage(op, { bucket: this.bucket, ...body }, await this.token(), file);
    return r.error
      ? { data: null, error: new StorageError(r.error, r.status) }
      : { data: r.data, error: null };
  }

  async upload(
    path: string,
    body: Blob | ArrayBuffer | ArrayBufferView | string,
    opts?: { contentType?: string; upsert?: boolean; cacheControl?: string },
  ) {
    const type = opts?.contentType ?? (body instanceof Blob ? body.type : "") ?? "";
    const blob =
      body instanceof Blob
        ? body
        : new Blob([body as BlobPart], { type: type || "application/octet-stream" });
    return this.call(
      "upload",
      {
        path,
        contentType: type || blob.type || "application/octet-stream",
        upsert: !!opts?.upsert,
      },
      blob,
    );
  }
  update(path: string, body: Blob, opts?: { contentType?: string }) {
    return this.upload(path, body, { ...opts, upsert: true });
  }

  async download(path: string): Promise<{ data: Blob | null; error: StorageError | null }> {
    if (typeof window !== "undefined") {
      const token = await this.token();
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (token) headers["authorization"] = `Bearer ${token}`;
      const r = await fetch(`${SELFHOST_PREFIX}/storage/download`, {
        method: "POST",
        headers,
        body: JSON.stringify({ bucket: this.bucket, path }),
      });
      if (!r.ok) return { data: null, error: new StorageError("Object not found", r.status) };
      return { data: await r.blob(), error: null };
    }
    const r = await this.t.storage("download", { bucket: this.bucket, path }, await this.token());
    return r.error
      ? { data: null, error: new StorageError(r.error, r.status) }
      : { data: r.data as Blob, error: null };
  }

  list(
    prefix?: string,
    opts?: {
      limit?: number;
      offset?: number;
      search?: string;
      sortBy?: { column: string; order: string };
    },
  ) {
    return this.call("list", { prefix: prefix ?? "", ...opts });
  }
  remove(paths: string[]) {
    return this.call("remove", { paths });
  }
  move(from: string, to: string) {
    return this.call("move", { from, to });
  }
  copy(from: string, to: string) {
    return this.call("copy", { from, to });
  }
  async createSignedUrl(path: string, expiresIn: number, opts?: { download?: string | boolean }) {
    const r = await this.call("sign", { path, expiresIn, download: opts?.download ?? false });
    return r.error
      ? { data: null, error: r.error }
      : { data: { signedUrl: absolute(r.data.signedUrl as string) }, error: null };
  }
  async createSignedUrls(paths: string[], expiresIn: number) {
    const out = [];
    for (const path of paths) {
      const r = await this.createSignedUrl(path, expiresIn);
      out.push({ path, signedUrl: r.data?.signedUrl ?? null, error: r.error?.message ?? null });
    }
    return { data: out, error: null };
  }
  getPublicUrl(path: string) {
    return {
      data: {
        publicUrl: absolute(
          `${SELFHOST_PREFIX}/storage/public/${encodeURIComponent(this.bucket)}/${path.split("/").map(encodeURIComponent).join("/")}`,
        ),
      },
    };
  }
}

function absolute(path: string): string {
  if (typeof window !== "undefined") return new URL(path, window.location.origin).href;
  return `${(process.env["SITE_URL"] ?? "").replace(/\/+$/, "")}${path}`;
}

export class StorageClient {
  constructor(
    private readonly t: Transport,
    private readonly token: () => Promise<string | undefined>,
  ) {}
  from(bucket: string) {
    return new BucketApi(this.t, bucket, this.token);
  }
  async listBuckets() {
    const r = await this.t.storage("buckets", {}, await this.token());
    return r.error
      ? { data: null, error: new StorageError(r.error, r.status) }
      : { data: r.data, error: null };
  }
}
