import { describe, expect, test } from "bun:test";
import { beginAi, budgetMessage, fetchWithBudget, isTimeout } from "./ai-budget";

describe("budget gate", () => {
  test("blocked requests never reach the provider", async () => {
    const db = {
      rpc: async () => ({
        data: { ok: false, code: "user_daily_quota", retry_after: 7200 },
        error: null,
      }),
    };
    const r = await beginAi(db, "u", "assistant", "key-12345", 10);
    expect(r).toEqual({ ok: false, code: "user_daily_quota", retry_after: 7200 });
  });
  test("database failure fails closed", async () => {
    const db = { rpc: async () => ({ data: null, error: { message: "x" } }) };
    expect((await beginAi(db, "u", "assistant", "key-12345", 10)).ok).toBe(false);
  });
  test("quota retry message", () => {
    expect(budgetMessage("rate_limited", 60)).toBe(
      "Too many questions in a minute. Try again in 60s.",
    );
  });
});

describe("fetchWithBudget", () => {
  const noSleep = async () => {};
  test("429 is retried exactly once", async () => {
    let calls = 0;
    const { res } = await fetchWithBudget(
      async () => {
        calls++;
        return new Response("", { status: 429 });
      },
      1000,
      noSleep,
    );
    expect(calls).toBe(2);
    expect(res.status).toBe(429);
  });
  test("success is not retried", async () => {
    let calls = 0;
    await fetchWithBudget(
      async () => {
        calls++;
        return new Response("ok");
      },
      1000,
      noSleep,
    );
    expect(calls).toBe(1);
  });
  test("timeout aborts the request", async () => {
    let sig: AbortSignal | undefined;
    const p = fetchWithBudget((s) => {
      sig = s;
      return new Promise<Response>((_, rej) =>
        s.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))),
      );
    }, 20);
    await expect(p).rejects.toBeDefined();
    expect(isTimeout(new Error("x"), sig)).toBe(true);
  });
});
