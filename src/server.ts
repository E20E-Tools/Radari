import "./lib/error-capture";
// Self-host: the in-app replacement for the hosted backend (src/selfhost).
import { normalizeRequest, selfhostFetch } from "./selfhost/server/http";
import { registerSelfhost } from "./selfhost/server/register";
// Self-host: true only in upstream's isolated test runs (vite.config.ts), which bring their own
// stand-in backend; never in a build.
declare const __SELFHOST_UPSTREAM_BACKEND__: boolean | undefined;
const selfhostBackend = !(
  typeof __SELFHOST_UPSTREAM_BACKEND__ === "boolean" && __SELFHOST_UPSTREAM_BACKEND__
);

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { createPageNonce, pageCsp } from "./lib/page-security";
import { setDbErrorSink } from "./lib/safe-db-error";

// Error monitoring sinks (server only). Recording is fire-and-forget and never alters responses.
setDbErrorSink((message, context) => {
  void import("./lib/error-monitoring.server").then((m) =>
    m.reportServerError({
      category: "database",
      severity: "high",
      module: `db:${context}`,
      message,
    }),
  );
});
/** Awaited (max 1.5 s) so the record lands before the worker finishes the request. */
async function reportSsrFailure(error: unknown, path: string) {
  const record = import("./lib/error-monitoring.server")
    .then((m) => m.recordThrown(error, { category: "server", severity: "critical", module: path }))
    .catch(() => undefined);
  await Promise.race([record, new Promise((r) => setTimeout(r, 1_500))]);
}
import type { RequestHandler } from "@tanstack/react-start/server";
import type { Register } from "@tanstack/react-router";

type ServerEntry = {
  fetch: RequestHandler<Register>;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

/**
 * A browser that leaves mid-render (navigation, closed tab) aborts the request signal, and h3
 * answers with the same 500 "HTTPError" as a crash. That is not a server failure: recording it as
 * a critical SSR error queued an admin alert for every dropped connection (CI, 5 Dec 2026).
 */
export function isClientDisconnect(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(
  response: Response,
  signal: AbortSignal,
): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  const captured = consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`);
  if (!isClientDisconnect(signal)) {
    console.error(captured);
    await reportSsrFailure(captured, "ssr");
  }
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

/** Retained for callers checking the diagnostic policy. Enforcement uses pageCsp. */
export function reportOnlyCsp(nonce: string): string {
  return pageCsp(nonce).concat("; report-uri /api/public/csp-report");
}

/** Only the exact embed page may be framed by other sites. */
export function isEmbedPath(pathname: string): boolean {
  return pathname === "/embed" || pathname === "/embed/";
}

export function withSecurityHeaders(response: Response, nonce: string, embed = false): Response {
  const headers = new Headers(response.headers);
  headers.delete("Content-Security-Policy-Report-Only");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  // Logo files carry their own stricter policy (default-src 'none'); keep it.
  if (!headers.get("Content-Security-Policy")?.startsWith("default-src 'none'"))
    headers.set("Content-Security-Policy", pageCsp(nonce, embed));
  if (embed) {
    headers.delete("X-Frame-Options");
  } else headers.set("X-Frame-Options", "DENY");
  if (headers.get("Content-Type")?.includes("text/html")) {
    headers.set("Cache-Control", "no-store");
    headers.delete("ETag");
  }
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * API paths never render the website: an unknown path or a method without a handler falls through
 * to the HTML app with 200, which hides method restrictions. Answer 404 (GET/HEAD) or 405 instead.
 */
export function refuseApiFallthrough(pathname: string, method: string, response: Response) {
  if (!pathname.startsWith("/api/") && !pathname.startsWith("/brand/")) return response;
  if (!response.headers.get("content-type")?.includes("text/html")) return response;
  const read = method === "GET" || method === "HEAD";
  return Response.json(
    { error: read ? "not_found" : "method_not_allowed" },
    { status: read ? 404 : 405, headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * Vercel Cron calls job paths with GET and `Authorization: Bearer $CRON_SECRET`. Job handlers are
 * POST-only and read no body, so an authenticated GET is passed on as POST; each job still checks
 * the secret itself. Every other request is returned unchanged.
 */
export function cronRequest(request: Request): Request {
  if (request.method !== "GET" || !request.headers.has("authorization")) return request;
  if (!new URL(request.url).pathname.startsWith("/api/public/jobs/")) return request;
  return new Request(request, { method: "POST" });
}

export default {
  async fetch(raw: Request) {
    // Self-host: proxy headers, then the backend's own routes (/_selfhost/v1/*, /setup, /server-admin).
    let incoming = raw;
    if (selfhostBackend) {
      registerSelfhost();
      incoming = normalizeRequest(raw);
      const own = await selfhostFetch(incoming);
      if (own) return own;
    }
    const request = cronRequest(incoming);
    const nonce = createPageNonce();
    const url = new URL(request.url);
    const pathname = url.pathname;
    const embed = isEmbedPath(pathname);
    try {
      const handler = await getServerEntry();
      const response = refuseApiFallthrough(
        pathname,
        request.method,
        await handler.fetch(request, { context: { nonce } }),
      );
      if (pathname.startsWith("/api/public/jobs/")) {
        const { recordJobRun } = await import("./lib/job-runs.server");
        await recordJobRun(pathname, request, response);
      }
      return withSecurityHeaders(
        await normalizeCatastrophicSsrResponse(response, incoming.signal),
        nonce,
        embed,
      );
    } catch (error) {
      if (!isClientDisconnect(incoming.signal)) {
        console.error(error);
        await reportSsrFailure(error, new URL(request.url).pathname);
      }
      return withSecurityHeaders(
        new Response(renderErrorPage(), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
        nonce,
        embed,
      );
    }
  },
};
