import { describe, expect, it, test } from "bun:test";
import { isEmbedPath, refuseApiFallthrough, reportOnlyCsp, withSecurityHeaders } from "./server";
import { createPageNonce, pageCsp } from "./lib/page-security";

describe("FIX-09 headers", () => {
  it("only /embed and /embed/ may be framed", () => {
    expect(isEmbedPath("/embed")).toBe(true);
    expect(isEmbedPath("/embed/")).toBe(true);
    expect(isEmbedPath("/embedx")).toBe(false);
    expect(isEmbedPath("/embed/x")).toBe(false);
  });
  it("report-only policy has no unsafe-inline scripts", () => {
    const p = reportOnlyCsp("abc");
    expect(p).toContain("script-src 'self' 'nonce-abc' 'wasm-unsafe-eval'");
    expect(p).not.toMatch(/script-src[^;]*unsafe-inline/);
  });
  it("allows same-origin scripts, requires inline nonces and denies inline event handlers", () => {
    const response = withSecurityHeaders(
      new Response("<html></html>", {
        headers: { "content-type": "text/html", etag: "old", "cache-control": "public" },
      }),
      "abc",
    );
    expect(response.headers.get("Content-Security-Policy")).toContain(
      "script-src 'self' 'nonce-abc' 'wasm-unsafe-eval'",
    );
    expect(response.headers.get("Content-Security-Policy")).toContain("script-src-attr 'none'");
    expect(response.headers.get("Content-Security-Policy-Report-Only")).toBeNull();
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("ETag")).toBeNull();
  });
  it("preserves embedding only for the exact embed page without caching its nonce", () => {
    const response = withSecurityHeaders(
      new Response("", { headers: { "content-type": "text/html" } }),
      "abc",
      true,
    );
    expect(response.headers.get("Content-Security-Policy")).toContain("frame-ancestors *");
    expect(response.headers.get("X-Frame-Options")).toBeNull();
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(withSecurityHeaders(new Response(), "abc").headers.get("X-Frame-Options")).toBe("DENY");
  });
  it("protects error responses and preserves non-HTML cache settings", () => {
    const response = withSecurityHeaders(
      new Response("error", { status: 500, headers: { "content-type": "text/html" } }),
      "abc",
    );
    expect(response.status).toBe(500);
    expect(response.headers.get("Content-Security-Policy")).toContain("'nonce-abc'");
    expect(
      withSecurityHeaders(
        new Response("{}", {
          headers: { "content-type": "application/json", "cache-control": "max-age=60" },
        }),
        "abc",
      ).headers.get("Cache-Control"),
    ).toBe("max-age=60");
  });
  it("uses fresh 128-bit nonces and rejects policy injection", () => {
    const first = createPageNonce();
    expect(atob(first).length).toBe(16);
    expect(createPageNonce()).not.toBe(first);
    expect(() => pageCsp("bad'; script-src *")).toThrow("Invalid CSP nonce");
  });
});

describe("API paths never fall through to the website", () => {
  const html = () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } });
  test("unsupported write method on an API path is 405", async () => {
    const r = refuseApiFallthrough("/api/public/track", "PUT", html());
    expect(r.status).toBe(405);
    expect(await r.json()).toEqual({ error: "method_not_allowed" });
  });
  test("GET on a write-only or unknown API path is 404, not the HTML app", () => {
    expect(refuseApiFallthrough("/api/public/client-error", "GET", html()).status).toBe(404);
  });
  test("real API JSON responses and normal pages are untouched", () => {
    const json = Response.json({ ok: true }, { status: 201 });
    expect(refuseApiFallthrough("/api/public/v1/technologies", "GET", json)).toBe(json);
    const page = html();
    expect(refuseApiFallthrough("/manage", "GET", page)).toBe(page);
  });
});

describe("editor preview framing", () => {
  it("allows only Lovable editor origins to frame editor preview hosts", async () => {
    const { isEditorPreviewHost } = await import("./lib/page-security");
    expect(isEditorPreviewHost("id-preview--7375727b-dc71.lovable.app")).toBe(true);
    expect(isEditorPreviewHost("abc.lovableproject.com")).toBe(true);
    expect(isEditorPreviewHost("technology-radar-live.lovable.app")).toBe(false);
    expect(isEditorPreviewHost("radar.e20e.tools")).toBe(false);
    expect(isEditorPreviewHost("id-preview--x.lovable.app.evil.com")).toBe(false);
    const r = withSecurityHeaders(
      new Response("", { headers: { "content-type": "text/html" } }),
      "abc",
      false,
      true,
    );
    const csp = r.headers.get("Content-Security-Policy") ?? "";
    expect(csp).toContain("frame-ancestors 'self' https://lovable.dev https://*.lovable.dev");
    expect(csp).not.toContain("frame-ancestors *");
    expect(r.headers.get("X-Frame-Options")).toBeNull();
  });
  it("published hosts keep framing denied", () => {
    const r = withSecurityHeaders(
      new Response("", { headers: { "content-type": "text/html" } }),
      "abc",
    );
    expect(r.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(r.headers.get("X-Frame-Options")).toBe("DENY");
  });
});

describe("scheduled jobs called by Vercel Cron", () => {
  test("an authenticated GET to a job path is handled as the job's POST", async () => {
    const { cronRequest } = await import("./server");
    const r = cronRequest(
      new Request("https://x.test/api/public/jobs/health-checks", {
        headers: { authorization: "Bearer s" },
      }),
    );
    expect(r.method).toBe("POST");
    expect(r.headers.get("authorization")).toBe("Bearer s");
  });

  test("other requests are passed through unchanged", async () => {
    const { cronRequest } = await import("./server");
    const anonymousJob = new Request("https://x.test/api/public/jobs/health-checks");
    const page = new Request("https://x.test/technologies", {
      headers: { authorization: "Bearer s" },
    });
    expect(cronRequest(anonymousJob)).toBe(anonymousJob);
    expect(cronRequest(page)).toBe(page);
  });
});
