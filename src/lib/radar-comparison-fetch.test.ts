import { describe, expect, test } from "bun:test";
import { fetchRadarExport } from "./radar-comparison-fetch.server";

const PUBLIC = async () => ["93.184.216.34"];
const ok = (body: string, type = "application/json") =>
  (async () =>
    new Response(body, { headers: { "content-type": type } })) as unknown as typeof fetch;

describe("fetchRadarExport", () => {
  test("returns the body from a public JSON answer without following redirects", async () => {
    let init: RequestInit | undefined;
    const doFetch = (async (_u: string, i: RequestInit) => {
      init = i;
      return new Response('{"items":[]}', { headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
    const r = await fetchRadarExport("https://radar.partner.example/x", 1000, {
      resolve: PUBLIC,
      doFetch,
    });
    expect(r).toEqual({ ok: true, text: '{"items":[]}' });
    expect(init?.redirect).toBe("manual");
    expect(init?.credentials).toBe("omit");
  });
  test("refuses private addresses before connecting", async () => {
    let called = false;
    const r = await fetchRadarExport("https://radar.partner.example/x", 1000, {
      resolve: async () => ["10.0.0.5"],
      doFetch: (async () => {
        called = true;
        return new Response("{}");
      }) as unknown as typeof fetch,
    });
    expect(r.ok).toBe(false);
    expect(called).toBe(false);
  });
  test("refuses redirects, errors, non-JSON and oversized bodies", async () => {
    const run = (doFetch: typeof fetch, max = 1000) =>
      fetchRadarExport("https://radar.partner.example/x", max, { resolve: PUBLIC, doFetch });
    const redirect = (async () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://elsewhere" },
      })) as unknown as typeof fetch;
    expect(await run(redirect)).toMatchObject({ ok: false, code: "redirect" });
    expect(
      await run((async () => new Response("x", { status: 500 })) as unknown as typeof fetch),
    ).toMatchObject({ ok: false, code: "http_500" });
    expect(await run(ok("<html>", "text/html"))).toMatchObject({ ok: false, code: "not_json" });
    expect(await run(ok("x".repeat(50)), 10)).toMatchObject({ ok: false, code: "too_large" });
  });
  test("a slow site hits the deadline", async () => {
    const slow = ((_u: string, i: RequestInit) =>
      new Promise((_, reject) =>
        i.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
      )) as unknown as typeof fetch;
    const r = await fetchRadarExport("https://radar.partner.example/x", 1000, {
      resolve: PUBLIC,
      doFetch: slow,
      timeoutMs: 30,
    });
    expect(r).toMatchObject({ ok: false, code: "timeout" });
  });
});
