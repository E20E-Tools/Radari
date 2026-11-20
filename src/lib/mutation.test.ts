import { describe, expect, test } from "bun:test";
import { classifyError, createInflight, runSave } from "./mutation";

describe("failure classification", () => {
  test("offline", () =>
    expect(classifyError(new TypeError("Failed to fetch"), false).kind).toBe("offline"));
  test("401", () =>
    expect(classifyError({ status: 401, message: "JWT expired" }, true).kind).toBe("unauthorized"));
  test("403", () =>
    expect(classifyError({ code: "42501", message: "not_authorized" }, true).kind).toBe(
      "forbidden",
    ));
  test("timeout", () =>
    expect(classifyError({ name: "TimeoutError", message: "Request timed out" }, true).kind).toBe(
      "timeout",
    ));
  test("constraint", () =>
    expect(classifyError({ code: "P0001", message: "invalid_ring" }, true).kind).toBe(
      "constraint",
    ));
  test("conflict", () =>
    expect(classifyError({ code: "P0001", message: "stale_revision" }, true).kind).toBe(
      "conflict",
    ));
});

describe("runSave", () => {
  test("offline never calls the server", async () => {
    let calls = 0;
    const r = await runSave(
      async () => {
        calls++;
        return { data: 1, error: null };
      },
      { idempotent: true, online: () => false },
    );
    expect(r.ok).toBe(false);
    expect(calls).toBe(0);
  });
  test("timeouts retry only idempotent saves", async () => {
    let calls = 0;
    const slow = () => {
      calls++;
      return new Promise<{ data: number; error: null }>(() => {});
    };
    await runSave(slow, { idempotent: false, timeoutMs: 5, online: () => true });
    expect(calls).toBe(1);
    calls = 0;
    await runSave(slow, { idempotent: true, retries: 2, timeoutMs: 5, online: () => true });
    expect(calls).toBe(3);
  });
  test("constraint failures are not retried", async () => {
    let calls = 0;
    const r = await runSave(
      async () => {
        calls++;
        return { data: null, error: { code: "P0001", message: "invalid_ring" } };
      },
      { idempotent: true, online: () => true },
    );
    expect(calls).toBe(1);
    expect(r.ok ? "" : r.failure.kind).toBe("constraint");
  });
  test("success returns the value", async () => {
    const r = await runSave(async () => ({ data: 7, error: null }), {
      idempotent: false,
      online: () => true,
    });
    expect(r).toEqual({ ok: true, value: 7 });
  });
});

describe("double submit", () => {
  test("second call while busy is ignored", async () => {
    const f = createInflight();
    let calls = 0;
    const slow = () =>
      new Promise<boolean>((r) => {
        calls++;
        setTimeout(() => r(true), 10);
      });
    const [a, b] = await Promise.all([f.run("x", slow, false), f.run("x", slow, false)]);
    expect([a, b]).toEqual([true, false]);
    expect(calls).toBe(1);
  });
});
