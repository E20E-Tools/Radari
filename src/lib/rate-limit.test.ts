import { describe, expect, test } from "bun:test";
import { RATE_LIMITS, rateHeaders, tooManyRequests } from "./rate-limit";

describe("public API rate limits", () => {
  test("tier limits per minute", () => {
    expect(RATE_LIMITS.anonymous).toBe(10);
    expect(RATE_LIMITS.authenticated).toBe(100);
    expect(RATE_LIMITS.api_key).toBe(1000);
  });
  test("blocked response carries headers and retry time", async () => {
    const r = tooManyRequests({ allowed: false, limit: 10, remaining: 0, reset: 1030 }, "ar");
    expect(r.status).toBe(429);
    expect(r.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(((await r.json()) as { error: string }).error).toBe("rate_limited");
  });
  test("retry-after counts down to the window reset", () => {
    const h = rateHeaders({ allowed: false, limit: 10, remaining: 0, reset: 1030 }, 1000_000);
    expect(h["Retry-After"]).toBe("30");
    expect(
      rateHeaders({ allowed: true, limit: 10, remaining: 3, reset: 1030 })["Retry-After"],
    ).toBe(undefined);
  });
});

test("track limiter runs before reading the request body", async () => {
  const source = await Bun.file("src/routes/api/public/track.ts").text();
  expect(source.indexOf('checkRateLimit(request, "track"')).toBeLessThan(
    source.indexOf("await readBodyLimited("),
  );
  expect(source).toContain("if (!rate.allowed) return tooManyRequests");
});
