import { afterEach, describe, expect, test } from "bun:test";
import { DEFAULT_SITE_URL, siteUrl } from "./site-url";

afterEach(() => {
  delete process.env["SITE_URL"];
});

describe("siteUrl", () => {
  test("uses SITE_URL without a trailing slash", () => {
    process.env["SITE_URL"] = "http://localhost:8080/";
    expect(siteUrl()).toBe("http://localhost:8080");
  });
  test("falls back to the production domain", () => {
    expect(siteUrl()).toBe(DEFAULT_SITE_URL);
  });
  test("ignores values that are not http(s) origins", () => {
    process.env["SITE_URL"] = "javascript:alert(1)";
    expect(siteUrl()).toBe(DEFAULT_SITE_URL);
  });
});
