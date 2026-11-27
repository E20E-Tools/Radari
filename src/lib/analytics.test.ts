import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import { clientKey, isAllowedOrigin, parseTrackBody, trustedClientIp } from "./analytics";

// These cases send `cf-connecting-ip`, the header the Cloudflare edge sets (see client-ip.test.ts).
const savedIpSource = process.env["CLIENT_IP_SOURCE"];
beforeAll(() => {
  process.env["CLIENT_IP_SOURCE"] = "cloudflare";
});
afterAll(() => {
  if (savedIpSource === undefined) delete process.env["CLIENT_IP_SOURCE"];
  else process.env["CLIENT_IP_SOURCE"] = savedIpSource;
});

describe("forgery validation", () => {
  test("accepts a plain view and a search with text", () => {
    expect(parseTrackBody('{"kind":"view"}')).toEqual({ kind: "view" });
    expect(parseTrackBody('{"kind":"search","query":"docker"}')).toEqual({
      kind: "search",
      query: "docker",
    });
  });
  test("accepts technology views with an item id only", () => {
    expect(parseTrackBody('{"kind":"tech","query":"kafka"}')).toEqual({
      kind: "tech",
      query: "kafka",
    });
    expect(parseTrackBody('{"kind":"tech"}')).toBeNull();
    expect(parseTrackBody(JSON.stringify({ kind: "tech", query: "x".repeat(121) }))).toBeNull();
  });
  test("accepts a search result count only on searches", () => {
    expect(parseTrackBody('{"kind":"search","query":"zig","results":0}')).toEqual({
      kind: "search",
      query: "zig",
      results: 0,
    });
    expect(parseTrackBody('{"kind":"view","results":0}')).toBeNull();
    expect(parseTrackBody('{"kind":"search","query":"zig","results":-1}')).toBeNull();
    expect(parseTrackBody('{"kind":"search","query":"zig","results":1.5}')).toBeNull();
  });
  test("rejects unknown event types", () => expect(parseTrackBody('{"kind":"admin"}')).toBeNull());
  test("rejects spoofed visitor ids and extra fields", () => {
    expect(parseTrackBody('{"kind":"view","visitor_id":"forged"}')).toBeNull();
  });
  test("rejects search text over 200 characters", () => {
    expect(parseTrackBody(JSON.stringify({ kind: "search", query: "x".repeat(201) }))).toBeNull();
  });
  test("rejects oversized and malformed bodies", () => {
    expect(parseTrackBody("x".repeat(2000))).toBeNull();
    expect(parseTrackBody("not json")).toBeNull();
  });
  test("cross-site posts are refused, same-origin allowed", () => {
    expect(
      isAllowedOrigin(
        new Headers({ origin: "https://evil.example" }),
        "https://radar.e20e.tools/api/public/track",
      ),
    ).toBe(false);
    expect(
      isAllowedOrigin(
        new Headers({ "sec-fetch-site": "cross-site" }),
        "https://radar.e20e.tools/x",
      ),
    ).toBe(false);
    expect(
      isAllowedOrigin(
        new Headers({ origin: "https://radar.e20e.tools" }),
        "https://radar.e20e.tools/x",
      ),
    ).toBe(true);
  });
  test("visitor key comes from the connection, not the browser body", () => {
    expect(clientKey(new Headers({ "cf-connecting-ip": "1.2.3.4", "user-agent": "UA" }))).toBe(
      "1.2.3.4|UA",
    );
  });
  test("spoofed forwarding headers are ignored", () => {
    const h = new Headers({
      "x-forwarded-for": "9.9.9.9",
      "x-real-ip": "8.8.8.8",
      "user-agent": "UA",
    });
    expect(clientKey(h)).toBe("untrusted|UA");
    expect(trustedClientIp(new Headers({ "cf-connecting-ip": "1.2.3.4, 5.6.7.8" }))).toBeNull();
    expect(trustedClientIp(new Headers({ "cf-connecting-ip": "999.1.1.1" }))).toBeNull();
  });
  test("IPv6 visitors are grouped by /64 network", () => {
    const a = trustedClientIp(new Headers({ "cf-connecting-ip": "2001:db8:1:2:aaaa::1" }));
    const b = trustedClientIp(new Headers({ "cf-connecting-ip": "2001:db8:1:2:bbbb::9" }));
    expect(a).toBe("2001:db8:1:2::/64");
    expect(a).toBe(b);
  });
});
