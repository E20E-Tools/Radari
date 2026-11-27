import { beforeAll, afterAll, describe, expect, it } from "bun:test";
import { isAllowedOrigin, trustedClientIp } from "./analytics";
import { isPrivateAddress, safeProviderFetch } from "./ai-endpoint";
import { canonicalIpv6, ipNetworkKey, isGlobalAddress, parseIp } from "./ip-address";
import { adrAccess, parseAllowedRepos, toRawAdrUrl } from "./adr";
import { rateClientKey } from "./rate-limit";

// These cases send `cf-connecting-ip`, the header the Cloudflare edge sets (see client-ip.test.ts).
const savedIpSource = process.env["CLIENT_IP_SOURCE"];
beforeAll(() => {
  process.env["CLIENT_IP_SOURCE"] = "cloudflare";
});
afterAll(() => {
  if (savedIpSource === undefined) delete process.env["CLIENT_IP_SOURCE"];
  else process.env["CLIENT_IP_SOURCE"] = savedIpSource;
});

const URL_ = "https://radar.e20e.tools/api/public/track";
const ok = (h: Record<string, string>) => isAllowedOrigin(new Headers(h), URL_);

describe("isAllowedOrigin exact origin match", () => {
  it("accepts the same origin", () =>
    expect(ok({ origin: "https://radar.e20e.tools" })).toBe(true));
  it("rejects http vs https", () => expect(ok({ origin: "http://radar.e20e.tools" })).toBe(false));
  it("rejects port mismatch", () => {
    expect(ok({ origin: "https://radar.e20e.tools:8443" })).toBe(false);
    expect(
      isAllowedOrigin(new Headers({ origin: "http://localhost:3000" }), "http://localhost:8080/x"),
    ).toBe(false);
  });
  it("rejects non-canonical origin spellings", () =>
    expect(ok({ origin: "https://radar.e20e.tools:443" })).toBe(false));
  it("rejects invalid and path-bearing origins", () => {
    expect(ok({ origin: "not a url" })).toBe(false);
    expect(ok({ origin: "https://radar.e20e.tools/evil" })).toBe(false);
    expect(ok({ origin: "https://radar.e20e.tools.evil.com" })).toBe(false);
  });
  it("rejects null origin", () => expect(ok({ origin: "null" })).toBe(false));
  it("allows missing origin unless sec-fetch-site says cross-site", () => {
    expect(ok({})).toBe(true);
    expect(ok({ "sec-fetch-site": "cross-site" })).toBe(false);
  });
});

describe("trusted client IP", () => {
  it("ignores x-forwarded-for and x-real-ip entirely", () => {
    expect(
      trustedClientIp(new Headers({ "x-forwarded-for": "1.2.3.4", "x-real-ip": "1.2.3.4" })),
    ).toBeNull();
    expect(rateClientKey(new Headers({ "x-forwarded-for": "9.9.9.9" }))).toBe("untrusted");
  });
  it("groups compressed and expanded equivalent IPv6 into one /64", () => {
    const forms = [
      "2001:db8:0:0:1::1",
      "2001:0db8:0000:0000:0001:0000:0000:0001",
      "2001:DB8::1:0:0:1",
      "2001:db8:0:0:ffff:ffff:ffff:ffff",
    ];
    const keys = forms.map((f) => trustedClientIp(new Headers({ "cf-connecting-ip": f })));
    expect(new Set(keys)).toEqual(new Set(["2001:db8::/64"]));
  });
  it("handles :: at the start, which the old split-based grouping got wrong", () => {
    expect(ipNetworkKey("::1:2:3:4:5")).toBe("0:0:0:1::/64");
    expect(ipNetworkKey("2001:db8:1::")).toBe("2001:db8:1::/64");
    expect(ipNetworkKey("2001:db8:1:2::")).toBe(ipNetworkKey("2001:db8:1:2:ffff::"));
  });
  it("collapses IPv4-mapped IPv6 to the IPv4 key", () =>
    expect(ipNetworkKey("::ffff:203.0.113.9")).toBe("203.0.113.9"));
  it("rejects malformed values", () => {
    for (const v of [
      "1:2:3:4:5:6:7:8:9",
      "1::2::3",
      "::g",
      "fe80::1%eth0",
      "01.2.3.4",
      "1.2.3",
      ":::",
    ])
      expect(ipNetworkKey(v)).toBeNull();
  });
  it("canonicalises per RFC 5952", () => {
    expect(canonicalIpv6(parseIp("2001:0db8:0:0:0:0:2:1")!.bytes)).toBe("2001:db8::2:1");
    expect(canonicalIpv6(parseIp("2001:db8:0:1:1:1:1:1")!.bytes)).toBe("2001:db8:0:1:1:1:1:1");
  });
});

describe("SSRF address classification", () => {
  const blocked = [
    "127.0.0.1",
    "0.0.0.0",
    "10.1.2.3",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "224.0.0.1",
    "255.255.255.255",
    "240.0.0.1",
    "192.0.2.5",
    "198.51.100.1",
    "203.0.113.1",
    "198.18.0.1",
    "192.0.0.8",
    "::",
    "::1",
    "0:0:0:0:0:0:0:1",
    "fe80::1",
    "fc00::1",
    "fd12::1",
    "ff02::1",
    "fec0::1",
    "2001:db8::1",
    "3fff::1",
    "100::1",
    "2002:7f00:1::",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "0:0:0:0:0:ffff:a00:1",
    "::ffff:169.254.169.254",
    "64:ff9b::127.0.0.1",
    "64:ff9b::a9fe:a9fe",
    "64:ff9b:1::1",
    "64:ff9b:1:abcd::8.8.8.8",
    "::127.0.0.1",
    "2001::1",
    "localhost",
    "",
    "0x7f.1",
    "017700000001",
    "127.1",
    "[::1]",
  ];
  const allowed = [
    "8.8.8.8",
    "1.1.1.1",
    "2606:4700:4700::1111",
    "::ffff:8.8.8.8",
    "64:ff9b::8.8.8.8",
  ];
  it.each(blocked)("blocks %s", (ip) => expect(isPrivateAddress(ip)).toBe(true));
  it.each(allowed)("allows %s", (ip) => expect(isGlobalAddress(ip)).toBe(true));

  it("refuses a provider whose DNS returns a mapped private address", async () => {
    const r = safeProviderFetch(
      "https://api.groq.com/openai/v1",
      "/x",
      {},
      async () => ["::ffff:10.0.0.1"],
      async () => new Response("no"),
    );
    await expect(r).rejects.toMatchObject({ code: "private_address" });
  });
  it("refuses redirects without following them", async () => {
    let calls = 0;
    const r = safeProviderFetch(
      "https://api.groq.com/openai/v1",
      "/x",
      { headers: { authorization: "Bearer k" } },
      async () => ["8.8.8.8"],
      async (_u, init) => {
        calls++;
        expect((init as RequestInit).redirect).toBe("manual");
        return new Response(null, { status: 302, headers: { location: "https://evil.example" } });
      },
    );
    await expect(r).rejects.toMatchObject({ code: "redirect" });
    expect(calls).toBe(1);
  });
});

describe("credential forwarding", () => {
  it("sends the ADR token only to allow-listed raw GitHub repos", () => {
    const list = parseAllowedRepos("acme/adrs");
    expect(adrAccess("https://raw.githubusercontent.com/acme/adrs/main/a.md", list).sendToken).toBe(
      true,
    );
    expect(adrAccess("https://raw.githubusercontent.com/evil/adrs/main/a.md", list).allowed).toBe(
      false,
    );
    expect(adrAccess("https://gitlab.com/acme/adrs/-/raw/main/a.md", list).sendToken).toBe(false);
    expect(adrAccess("https://docs.example.com/a.md", list).sendToken).toBe(false);
  });
  it("rejects IP-literal, credentialed and ported ADR URLs", () => {
    expect(toRawAdrUrl("https://127.0.0.1/a.md", ["127.0.0.1"])).toBeNull();
    expect(toRawAdrUrl("https://[::1]/a.md", ["[::1]"])).toBeNull();
    expect(toRawAdrUrl("https://user:pw@github.com/a/b/blob/main/x.md")).toBeNull();
    expect(toRawAdrUrl("https://github.com:444/a/b/blob/main/x.md")).toBeNull();
    expect(toRawAdrUrl("http://github.com/a/b/blob/main/x.md")).toBeNull();
  });
});
