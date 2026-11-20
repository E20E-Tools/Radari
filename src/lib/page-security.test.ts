import { describe, expect, it } from "bun:test";
import { backendConnectSources, FALLBACK_BACKEND_CONNECT, pageCsp } from "./page-security";

const connect = (csp: string) => csp.split("; ").find((d) => d.startsWith("connect-src"));

describe("CSP connect-src", () => {
  it("allows only the configured backend host over https and wss", () => {
    const csp = pageCsp("abc", false, false, "https://abcd.supabase.co");
    expect(connect(csp)).toBe(
      "connect-src 'self' blob: data: https://abcd.supabase.co wss://abcd.supabase.co",
    );
    expect(csp).not.toContain("*.supabase.co");
  });
  it("keeps the port of a self-hosted backend", () => {
    expect(backendConnectSources("https://db.example.org:8443/rest")).toBe(
      "https://db.example.org:8443 wss://db.example.org:8443",
    );
  });
  it("falls back to the wildcard only when the backend URL is missing or invalid", () => {
    expect(backendConnectSources("")).toBe(FALLBACK_BACKEND_CONNECT);
    expect(backendConnectSources("not a url")).toBe(FALLBACK_BACKEND_CONNECT);
  });
  it("allows same-origin analytics and chunks while inline scripts still need a nonce", () => {
    const csp = pageCsp("abc", false, false, "https://abcd.supabase.co");
    expect(csp.split("; ").find((d) => d.startsWith("script-src "))).toBe(
      "script-src 'self' 'nonce-abc' 'wasm-unsafe-eval'",
    );
    expect(csp).not.toContain("strict-dynamic");
    expect(csp).toContain("script-src-attr 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
  });
});
