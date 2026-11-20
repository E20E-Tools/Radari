import { describe, expect, test } from "bun:test";
import {
  checkProviderUrl,
  EndpointRefused,
  isPrivateAddress,
  makeDohResolver,
  maskKey,
  safeProviderFetch,
} from "./ai-endpoint";

describe("checkProviderUrl", () => {
  test("accepts approved HTTPS providers and canonicalises", () => {
    expect(checkProviderUrl("https://openrouter.ai/api/v1/")).toEqual({
      ok: true,
      baseUrl: "https://openrouter.ai/api/v1",
      host: "openrouter.ai",
    });
  });
  const bad: [string, string][] = [
    ["not a url", "invalid_url"],
    ["http://openrouter.ai/api/v1", "not_https"],
    ["https://user:pw@openrouter.ai/api/v1", "userinfo"],
    ["https://openrouter.ai:8443/api/v1", "port"],
    ["https://evil.example.com/api/v1", "not_allowlisted"],
    ["https://openrouter.ai.evil.com/api/v1", "not_allowlisted"],
    ["https://openrouter.ai/other", "not_allowlisted"],
    ["https://127.0.0.1/v1", "not_allowlisted"],
    ["https://openrouter.ai/api/v1?callback=https://evil", "invalid_url"],
  ];
  for (const [u, e] of bad)
    test(`refuses ${u}`, () =>
      expect(checkProviderUrl(u)).toEqual({ ok: false, error: e as never }));
});

describe("isPrivateAddress", () => {
  for (const ip of [
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "fd00::1",
    "fe80::1",
    "::ffff:10.0.0.1",
    "::ffff:7f00:1",
  ])
    test(`private ${ip}`, () => expect(isPrivateAddress(ip)).toBe(true));
  for (const ip of ["104.18.2.3", "8.8.8.8", "2606:4700::1111"])
    test(`public ${ip}`, () => expect(isPrivateAddress(ip)).toBe(false));
});

describe("safeProviderFetch", () => {
  const ok = (async () => new Response("{}")) as unknown as typeof fetch;
  test("refuses when DNS resolves to a private address (rebinding)", async () => {
    await expect(
      safeProviderFetch(
        "https://openrouter.ai/api/v1",
        "/x",
        {},
        async () => ["104.18.2.3", "10.0.0.5"],
        ok,
      ),
    ).rejects.toBeInstanceOf(EndpointRefused);
  });
  test("refuses when DNS fails", async () => {
    await expect(
      safeProviderFetch(
        "https://openrouter.ai/api/v1",
        "/x",
        {},
        async () => {
          throw new Error("x");
        },
        ok,
      ),
    ).rejects.toThrow("dns_failed");
  });
  test("refuses malicious provider before any request", async () => {
    let called = false;
    const spy = (async () => {
      called = true;
      return new Response();
    }) as unknown as typeof fetch;
    await expect(
      safeProviderFetch("https://attacker.example/v1", "/x", {}, async () => ["1.1.1.1"], spy),
    ).rejects.toThrow("not_allowlisted");
    expect(called).toBe(false);
  });
  test("never follows redirects", async () => {
    let seen: RequestInit | undefined;
    const spy = (async (_u: string, i: RequestInit) => {
      seen = i;
      return new Response();
    }) as unknown as typeof fetch;
    await safeProviderFetch(
      "https://api.groq.com/openai/v1",
      "/chat/completions",
      { redirect: "follow" },
      async () => ["104.18.2.3"],
      spy,
    );
    expect(seen?.redirect).toBe("manual");
  });
});

test("masked key never contains more than the last 4 characters", () => {
  expect(maskKey("abcd", true)).toBe("••••abcd");
  expect(maskKey("", false)).toBe("");
});

describe("makeDohResolver", () => {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  test("falls back to the second DNS server when the first one fails", async () => {
    const calls: string[] = [];
    const fake = (async (url: string) => {
      calls.push(url);
      if (url.startsWith("https://cloudflare-dns.com")) return json({}, 403);
      return json({ Status: 0, Answer: [{ type: 1, data: "104.18.38.236" }] });
    }) as unknown as typeof fetch;
    const ips = await makeDohResolver(fake)("api.groq.com");
    expect(ips).toEqual(["104.18.38.236", "104.18.38.236"]);
    expect(calls.some((c) => c.startsWith("https://dns.google"))).toBe(true);
  });

  test("an AAAA failure does not block a valid A answer", async () => {
    const fake = (async (url: string) =>
      url.includes("type=AAAA")
        ? json({}, 500)
        : json({
            Status: 0,
            Answer: [{ type: 1, data: "172.64.149.20" }],
          })) as unknown as typeof fetch;
    expect(await makeDohResolver(fake)("api.groq.com")).toEqual(["172.64.149.20"]);
  });

  test("throws when no server returns an address", async () => {
    const fake = (async () => json({}, 503)) as unknown as typeof fetch;
    await expect(makeDohResolver(fake)("api.groq.com")).rejects.toThrow("dns");
  });
});

test("refuses a provider redirect instead of following it", async () => {
  const fake = (async () =>
    new Response(null, {
      status: 302,
      headers: { location: "http://10.0.0.1/" },
    })) as unknown as typeof fetch;
  await expect(
    safeProviderFetch(
      "https://api.groq.com/openai/v1",
      "/chat/completions",
      {},
      async () => ["104.18.38.236"],
      fake,
    ),
  ).rejects.toBeInstanceOf(EndpointRefused);
});
