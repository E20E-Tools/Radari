import { describe, expect, test } from "bun:test";
import { generateApiKey, hashApiKey, hasApiScope, isKeyExpired } from "./api-keys";
import { technologyQuery, publicOptions, retiredEditionsResponse } from "./public-api";
import { openapi } from "./openapi";
describe("API key rules", () => {
  test("SHA-256 is deterministic hexadecimal", async () => {
    expect(await hashApiKey("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
  test("keys contain 32 random bytes in URL-safe form", () => {
    const a = generateApiKey();
    expect(a).toMatch(/^rk_[A-Za-z0-9_-]{43}$/);
    expect(generateApiKey()).not.toBe(a);
  });
  test("scopes are exact and never imply other permissions", () => {
    expect(hasApiScope(["sync"], "read")).toBe(false);
    expect(hasApiScope(["read"], "sync")).toBe(false);
    expect(hasApiScope(["read", "sync"], "sync")).toBe(true);
    expect(hasApiScope([], "read")).toBe(false);
  });
  test("expiry fails closed at boundary and for malformed dates", () => {
    expect(isKeyExpired(null, 1000)).toBe(false);
    expect(isKeyExpired(new Date(1000).toISOString(), 1000)).toBe(true);
    expect(isKeyExpired(new Date(1001).toISOString(), 1000)).toBe(false);
    expect(isKeyExpired("invalid")).toBe(true);
  });
});
describe("public API contract", () => {
  test("pagination defaults and anonymous limits", () => {
    expect(technologyQuery(false).parse({})).toEqual({ page: 1, per_page: 25 });
    for (const value of ["0", "101", "1.5", "NaN", ""])
      expect(technologyQuery(false).safeParse({ per_page: value }).success).toBe(false);
    expect(technologyQuery(false).safeParse({ per_page: "100" }).success).toBe(true);
  });
  test("read keys raise limit only to 500", () => {
    expect(technologyQuery(true).safeParse({ per_page: "500" }).success).toBe(true);
    expect(technologyQuery(true).safeParse({ per_page: "501" }).success).toBe(false);
  });
  test("invalid page and ring rejected", () => {
    for (const page of ["0", "-1", "1.1", "Infinity"])
      expect(technologyQuery(false).safeParse({ page }).success).toBe(false);
    expect(technologyQuery(false).safeParse({ ring: "secret" }).success).toBe(false);
  });
  test("CORS preflight allows bearer authorization", () => {
    const r = publicOptions();
    expect(r.status).toBe(204);
    expect(r.headers.get("Access-Control-Allow-Headers")).toContain("Authorization");
  });
  test("retired editions return 410 without historical data", async () => {
    const response = retiredEditionsResponse();
    expect(response.status).toBe(410);
    expect(await response.json()).toEqual({ error: "gone" });
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });
  test("OpenAPI documents all read routes", () => {
    expect(openapi.openapi).toBe("3.1.0");
    expect(Object.keys(openapi.paths)).toHaveLength(3);
    expect(Object.keys(openapi.paths)).not.toContain("/api/public/v1/editions");
  });
});
