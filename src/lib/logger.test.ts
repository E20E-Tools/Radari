import { describe, expect, test } from "bun:test";
import { formatLog, redact } from "./logger";

describe("structured logger", () => {
  test("writes one JSON line with level and event", () => {
    const o = JSON.parse(formatLog("error", "sync_failed", { code: 42 }, new Date(0)));
    expect(o).toEqual({
      ts: "1970-01-01T00:00:00.000Z",
      level: "error",
      event: "sync_failed",
      code: 42,
    });
  });
  test("masks secrets, keys and emails", () => {
    const o = JSON.parse(
      formatLog("warn", "x", {
        password: "hunter2",
        msg: "user a@b.com used rk_abcdefghijklmnop",
        nested: { authorization: "Bearer z" },
      }),
    );
    expect(o.password).toBe("[redacted]");
    expect(o.msg).toBe("user [email] used [redacted]");
    expect(o.nested.authorization).toBe("[redacted]");
  });
});

describe("redact fails closed", () => {
  const SENTINEL = "SYNTHETIC_TEST_ONLY";
  test("secrets nested beyond the depth limit never appear", () => {
    const deep = { a: { b: { c: { d: { e: { password: SENTINEL, note: SENTINEL } } } } } };
    const out = JSON.stringify(redact(deep));
    expect(out).not.toContain(SENTINEL);
    expect(out).toContain("[truncated]");
  });
  test("circular references are replaced, not thrown or leaked", () => {
    const o: Record<string, unknown> = { name: "x" };
    o.self = o;
    expect(JSON.parse(JSON.stringify(redact(o))).self).toBe("[circular]");
  });
  test("errors keep name/message (redacted) and nested causes", () => {
    const e = new Error("failed for a@b.com", { cause: new Error("Bearer abc.def.ghi-jkl") });
    const r = redact(e) as { name: string; message: string; cause: { message: string } };
    expect(r.message).toBe("failed for [email]");
    expect(r.cause.message).toBe("[redacted]");
  });
  test("generic bearer and JWT-shaped strings are masked", () => {
    const jwt = "eyJhbGciOi.eyJzdWIiOiJ4.c2lnbmF0dXJl";
    expect(redact(`auth Bearer opaque-token-123456 then ${jwt}`)).toBe(
      "auth [redacted] then [redacted]",
    );
  });
});
