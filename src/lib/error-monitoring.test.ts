import { describe, expect, test } from "bun:test";
import {
  clientErrorSchema,
  clientReportToInput,
  errorFingerprint,
  prepareError,
  redactText,
  sanitizeModule,
  sanitizeStack,
} from "./error-monitoring";

describe("error redaction", () => {
  test.each([
    ["password=hunter2 failed", "hunter2"],
    ['{"access_token":"abc.def.ghi"}', "abc.def.ghi"],
    ["refresh_token: r3fr3sh", "r3fr3sh"],
    ["Authorization: Bearer sk-live-1234567890abcdef", "1234567890abcdef"],
    ["Cookie: sb-session=xyz123; other=1", "xyz123"],
    ["key sb_secret_ABCDEFGHIJKLMN leaked", "ABCDEFGHIJKLMN"],
    ["groq gsk_abcdefghijklmnop", "abcdefghijklmnop"],
    ["jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig", "eyJhbGciOiJIUzI1NiJ9"],
    ["postgres://admin:pw@db.internal:5432/app", "admin:pw"],
    ["fetch https://user:secret@host.example/x", "user:secret"],
    ["contact jane.doe@example.com now", "jane.doe@example.com"],
    ["GET https://api.example.com/v1?token=abc&email=a@b.co", "token=abc"],
    ["x-api-key: 12345secret", "12345secret"],
  ])("removes secret from %s", (input, secret) => {
    const out = redactText(input);
    expect(out).not.toContain(secret);
  });

  test("caps message length and keeps the readable part", () => {
    const out = redactText(`TypeError: boom ${"x".repeat(5000)}`);
    expect(out.length).toBeLessThanOrEqual(500);
    expect(out.startsWith("TypeError: boom")).toBe(true);
  });

  test("stack keeps frames but drops origins, queries and secrets", () => {
    const stack = [
      "Error: x",
      "    at f (https://internal.example.com/assets/app.js?token=abc:10:5)",
      ...Array.from({ length: 40 }, (_, i) => `    at g${i} (/src/a.ts:${i}:1)`),
    ].join("\n");
    const out = sanitizeStack(stack);
    expect(out).not.toContain("internal.example.com");
    expect(out).not.toContain("token=abc");
    expect(out.split("\n").length).toBeLessThanOrEqual(21);
  });

  test("module drops query and collapses ids", () => {
    expect(sanitizeModule("/tech/3f2a1b4c-1111-4222-8333-444455556666?x=secret")).toBe("/tech/:id");
  });
});

describe("fingerprints group repeats", () => {
  test("same issue with different ids, numbers and emails shares a fingerprint", async () => {
    const a = await prepareError({
      category: "server",
      severity: "high",
      module: "/api/x",
      message: "User 123 a@b.co not found for 3f2a1b4c-1111-4222-8333-444455556666",
    });
    const b = await prepareError({
      category: "server",
      severity: "high",
      module: "/api/x",
      message: "User 98765 z@y.org not found for 00000000-1111-4222-8333-444455556666",
    });
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(a.fingerprint).toMatch(/^[0-9a-f]{32}$/);
  });

  test("different module or category gives a different fingerprint", async () => {
    const base = { module: "/a", message: "boom", category: "server" as const };
    const f1 = await errorFingerprint(base);
    expect(await errorFingerprint({ ...base, module: "/b" })).not.toBe(f1);
    expect(await errorFingerprint({ ...base, category: "database" })).not.toBe(f1);
  });

  test("line numbers changing between builds do not split a group", async () => {
    const m = { category: "frontend" as const, module: "/", message: "TypeError: x is undefined" };
    const f1 = await errorFingerprint({ ...m, stack: "Error\n    at render (/assets/a.js:10:5)" });
    const f2 = await errorFingerprint({ ...m, stack: "Error\n    at render (/assets/a.js:99:1)" });
    expect(f1).toBe(f2);
  });
});

describe("client reports are untrusted", () => {
  test("browser reports can never claim high or critical severity", () => {
    const r = clientErrorSchema.parse({ kind: "error", message: "x", route: "/" });
    expect(clientReportToInput(r).severity).toBe("low");
    const b = clientErrorSchema.parse({ kind: "boundary", message: "x", route: "/" });
    expect(clientReportToInput(b).severity).toBe("medium");
  });
  test("unknown fields and oversized values are rejected", () => {
    expect(
      clientErrorSchema.safeParse({ kind: "error", message: "x", route: "/", severity: "critical" })
        .success,
    ).toBe(false);
    expect(
      clientErrorSchema.safeParse({ kind: "error", message: "x".repeat(2001), route: "/" }).success,
    ).toBe(false);
  });
});
