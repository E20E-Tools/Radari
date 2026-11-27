import { describe, expect, test } from "bun:test";
import { clientIpSource, clientKey, trustedClientIp } from "./analytics";

// Review 2026-11-27 H1: only the header the hosting edge overwrites may decide the visitor address.
describe("client IP source detection", () => {
  test("Vercel runtime is detected from VERCEL and cannot be overridden", () => {
    expect(clientIpSource({ VERCEL: "1" }, undefined)).toBe("vercel");
    expect(clientIpSource({ VERCEL: "1", CLIENT_IP_SOURCE: "cloudflare" }, undefined)).toBe(
      "vercel",
    );
  });
  test("Cloudflare Workers runtime is detected from its user agent", () => {
    expect(clientIpSource({}, "Cloudflare-Workers")).toBe("cloudflare");
  });
  test("other hosts trust nothing unless CLIENT_IP_SOURCE names the edge", () => {
    expect(clientIpSource({}, "Node.js/22")).toBe("none");
    expect(clientIpSource({ CLIENT_IP_SOURCE: " Cloudflare " }, undefined)).toBe("cloudflare");
    expect(clientIpSource({ CLIENT_IP_SOURCE: "vercel" }, undefined)).toBe("vercel");
    expect(clientIpSource({ CLIENT_IP_SOURCE: "x-forwarded-for" }, undefined)).toBe("none");
  });
});

describe("trusted client IP per platform", () => {
  test("Vercel: x-vercel-forwarded-for decides; a spoofed cf-connecting-ip is ignored", () => {
    const h = new Headers({
      "x-vercel-forwarded-for": "203.0.113.7",
      "x-real-ip": "198.51.100.1",
      "cf-connecting-ip": "192.0.2.99",
      "x-forwarded-for": "192.0.2.98",
    });
    expect(trustedClientIp(h, "vercel")).toBe("203.0.113.7");
    // Rotating the Cloudflare header must not give a new key on Vercel.
    h.set("cf-connecting-ip", "192.0.2.100");
    expect(trustedClientIp(h, "vercel")).toBe("203.0.113.7");
  });
  test("Vercel: x-real-ip is the fallback when x-vercel-forwarded-for is absent", () => {
    expect(trustedClientIp(new Headers({ "x-real-ip": "198.51.100.1" }), "vercel")).toBe(
      "198.51.100.1",
    );
  });
  test("Vercel: a malformed or list value is refused, never replaced by the fallback", () => {
    const list = new Headers({
      "x-vercel-forwarded-for": "203.0.113.7, 10.0.0.1",
      "x-real-ip": "198.51.100.1",
    });
    expect(trustedClientIp(list, "vercel")).toBeNull();
    expect(trustedClientIp(new Headers({ "x-vercel-forwarded-for": "" }), "vercel")).toBeNull();
  });
  test("Vercel: IPv6 visitors are grouped by /64", () => {
    const a = new Headers({ "x-vercel-forwarded-for": "2001:db8:1:2:aaaa::1" });
    expect(trustedClientIp(a, "vercel")).toBe("2001:db8:1:2::/64");
  });
  test("Cloudflare: only cf-connecting-ip is read", () => {
    const h = new Headers({ "cf-connecting-ip": "192.0.2.5", "x-vercel-forwarded-for": "1.1.1.1" });
    expect(trustedClientIp(h, "cloudflare")).toBe("192.0.2.5");
    expect(trustedClientIp(new Headers({ "x-real-ip": "1.1.1.1" }), "cloudflare")).toBeNull();
  });
  test("none: no header is trusted", () => {
    const h = new Headers({
      "cf-connecting-ip": "192.0.2.5",
      "x-vercel-forwarded-for": "203.0.113.7",
      "x-real-ip": "198.51.100.1",
    });
    expect(trustedClientIp(h, "none")).toBeNull();
  });
  test("a missing header gives null on every platform", () => {
    for (const source of ["vercel", "cloudflare", "none"] as const)
      expect(trustedClientIp(new Headers({ "user-agent": "UA" }), source)).toBeNull();
  });
  test("the default source follows the runtime environment", () => {
    const saved = { vercel: process.env["VERCEL"], named: process.env["CLIENT_IP_SOURCE"] };
    try {
      process.env["VERCEL"] = "1";
      delete process.env["CLIENT_IP_SOURCE"];
      const h = new Headers({ "x-vercel-forwarded-for": "203.0.113.7", "user-agent": "UA" });
      expect(clientKey(h)).toBe("203.0.113.7|UA");
      expect(clientKey(new Headers({ "cf-connecting-ip": "192.0.2.5", "user-agent": "UA" }))).toBe(
        "untrusted|UA",
      );
    } finally {
      if (saved.vercel === undefined) delete process.env["VERCEL"];
      else process.env["VERCEL"] = saved.vercel;
      if (saved.named === undefined) delete process.env["CLIENT_IP_SOURCE"];
      else process.env["CLIENT_IP_SOURCE"] = saved.named;
    }
  });
});
