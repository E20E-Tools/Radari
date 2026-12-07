/**
 * Tech Radar self-hosted: requests the app server answers before the app itself
 * (src/server.ts calls `selfhostFetch` first). Also normalises proxy headers: the visitor address
 * from the trusted proxy becomes the header the app reads (CLIENT_IP_SOURCE=cloudflare), and
 * any copy of that header sent by the client is dropped.
 */
import type { Caller, QuerySpec } from "../shared/spec";
import { SELFHOST_PREFIX } from "../shared/spec";
import { authOp, verifyLink } from "./auth";
import { logFailure } from "./debug";
import { runQuery } from "./execute";
import { realtimeStream } from "./realtime";
import { serveSigned, servePublic, storageOp } from "./storage";
import { setupPage } from "./setup";
import { adminPage, opsApi, redirectOldAddress, serveBackupDownload, tlsAllowed } from "./ops";
import { countRequest, metricsResponse } from "./metrics";

const MAX_JSON = 2 * 1024 * 1024;
const MAX_UPLOAD = 25 * 1024 * 1024;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

/** Visitor address of a request that went through normalizeRequest. */
export function clientIp(req: Request): string | undefined {
  // Set by normalizeRequest; any client-sent copy is removed first.
  return req.headers.get("x-selfhost-peer") ?? undefined;
}

/** Visitor address from X-Forwarded-For, counting TRUST_PROXY_HOPS proxies from the right. */
function forwardedAddress(req: Request, hops: number): string | undefined {
  const list = (req.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  if (list.length < hops) return undefined;
  return list[list.length - hops];
}

/** The TCP peer address the Node server saw (srvx exposes it as `request.ip`). */
function peerAddress(req: Request): string | undefined {
  const ip = (req as Request & { ip?: unknown }).ip;
  if (typeof ip !== "string" || !ip) return undefined;
  return ip.startsWith("::ffff:") ? ip.slice(7) : ip;
}

/** Rebuilds the request with the public scheme/host and the trusted visitor address. */
export function normalizeRequest(req: Request): Request {
  const headers = new Headers(req.headers);
  headers.delete("cf-connecting-ip");
  headers.delete("x-vercel-forwarded-for");
  headers.delete("x-real-ip");
  headers.delete("x-selfhost-peer");
  const hops = Number(process.env["TRUST_PROXY_HOPS"] ?? 0);
  const ip = hops > 0 ? forwardedAddress(req, hops) : peerAddress(req);
  if (ip) {
    headers.set("cf-connecting-ip", ip);
    headers.set("x-selfhost-peer", ip);
  }
  const url = new URL(req.url);
  if (Number(process.env["TRUST_PROXY_HOPS"] ?? 0) > 0) {
    const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    if (proto === "https" || proto === "http") url.protocol = `${proto}:`;
    const host = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
    if (host && /^[a-z0-9.\-:[\]]+$/i.test(host)) url.host = host;
  }
  const init: RequestInit & { duplex?: string } = {
    method: req.method,
    headers,
    redirect: req.redirect,
    signal: req.signal,
  };
  if (req.method !== "GET" && req.method !== "HEAD") {
    init.body = req.body;
    init.duplex = "half";
  }
  return new Request(url.href, init);
}

function callerOf(req: Request): Caller {
  const h = req.headers.get("authorization") ?? "";
  const token = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  // Browsers never act as the service role; only in-process server calls can.
  return token && token.split(".").length === 3 ? { kind: "token", token } : { kind: "anon" };
}

/**
 * False when the browser says the request comes from another site. Behind the HTTPS proxy the app
 * sees http://, so the Origin's host (not its scheme) is compared with the requested host.
 */
/** The host of the site address people open (SITE_URL; a saved address replaces it at runtime). */
function siteHost(): string | null {
  try {
    return new URL(process.env["SITE_URL"] ?? "").host || null;
  } catch {
    return null;
  }
}

export function sameSite(req: Request): boolean {
  if (req.headers.get("sec-fetch-site") === "cross-site") return false;
  const origin = req.headers.get("origin");
  if (origin === null) return true;
  try {
    const o = new URL(origin);
    if (o.protocol !== "https:" && o.protocol !== "http:") return false;
    // A CDN in front (AWS CloudFront) forwards with the load balancer's Host, so the page's
    // Origin is the site address rather than the request's host.
    return o.host === new URL(req.url).host || o.host === siteHost();
  } catch {
    return false;
  }
}

async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_JSON) return null;
  const text = await req.text();
  if (text.length > MAX_JSON) return null;
  try {
    const v = JSON.parse(text || "{}");
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function selfhostFetch(req: Request): Promise<Response | null> {
  const url = new URL(req.url);
  const path = url.pathname;
  countRequest(req.method);

  if (path === "/metrics" && req.method === "GET") return metricsResponse(req);
  if (path === "/_selfhost/tls/allowed") return tlsAllowed(url);
  const moved = await redirectOldAddress(req);
  if (moved) return moved;
  if (path === "/setup" || path === "/setup/") return setupPage(req);
  if (path === "/server-admin" || path === "/server-admin/") return adminPage(req);
  // Upstream's health checks probe the sign-in service at SUPABASE_URL/auth/v1/health.
  if (path === "/auth/v1/health") return json({ name: "selfhost-auth", description: "ok" });
  if (!path.startsWith(SELFHOST_PREFIX + "/")) return null;

  const sub = path.slice(SELFHOST_PREFIX.length + 1);
  if (req.method === "GET") {
    if (sub === "auth/verify") return verifyLink(url, clientIp(req));
    if (sub === "storage/signed") return serveSigned(url);
    if (sub.startsWith("storage/public/")) {
      const [bucket, ...rest] = sub
        .slice("storage/public/".length)
        .split("/")
        .map(decodeURIComponent);
      return servePublic(bucket ?? "", rest.join("/"));
    }
    if (sub === "backup-download") return serveBackupDownload(url);
    if (sub === "health") return json({ ok: true });
    return json({ error: "not found" }, 404);
  }
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  if (!sameSite(req)) return json({ error: "cross-site request refused" }, 403);
  const caller = callerOf(req);

  if (sub === "query") {
    const spec = await readJson(req);
    if (!spec)
      return json(
        {
          data: null,
          error: { message: "Invalid request body", code: "PGRST102" },
          count: null,
          status: 400,
          statusText: "",
        },
        400,
      );
    const r = await runQuery(spec as unknown as QuerySpec, caller);
    logFailure(
      "query",
      `http ${caller.kind} ${String(spec["kind"])} ${String(spec["table"] ?? spec["fn"] ?? "")}`,
      r,
    );
    return json(r, 200);
  }
  if (sub.startsWith("auth/")) {
    const body = await readJson(req);
    if (!body) return json({ data: null, error: "Invalid request body", status: 400 }, 400);
    const op = sub.slice(5);
    if (op.startsWith("admin/"))
      return json({ data: null, error: "Not allowed", status: 403 }, 403);
    const ip = clientIp(req);
    const r = await authOp(op, body, caller, ip ? { ip } : {});
    logFailure("auth", `http ${caller.kind} ${op}`, r);
    return json(r, 200);
  }
  if (sub.startsWith("storage/")) {
    const op = sub.slice(8);
    if (op === "upload") {
      if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD)
        return json({ data: null, error: "Payload too large", status: 413 });
      const form = await req.formData().catch(() => null);
      const file = form?.get("file");
      let meta: Record<string, unknown> = {};
      try {
        meta = JSON.parse(String(form?.get("meta") ?? "{}"));
      } catch {
        /* invalid meta */
      }
      if (!(file instanceof Blob)) return json({ data: null, error: "No file", status: 400 });
      return json(await storageOp("upload", meta, caller, file));
    }
    const body = await readJson(req);
    if (!body) return json({ data: null, error: "Invalid request body", status: 400 }, 400);
    const r = await storageOp(op, body, caller);
    logFailure("storage", `http ${caller.kind} ${op}`, r);
    if (op === "download") {
      if (r.error || !(r.data instanceof Blob)) return json(r, r.status || 404);
      return new Response(r.data, {
        headers: {
          "content-type": "application/octet-stream",
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
      });
    }
    return json(r);
  }
  if (sub === "realtime") {
    const body = await readJson(req);
    return realtimeStream(body ?? {}, caller);
  }
  if (sub.startsWith("ops/")) return opsApi(sub.slice(4), req, caller);
  return json({ error: "not found" }, 404);
}
