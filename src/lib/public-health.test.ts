import { expect, test } from "bun:test";
import {
  createPublicHealth,
  PUBLIC_HEALTH_CACHE_MS,
  PUBLIC_HEALTH_TIMEOUT_MS,
} from "./public-health.server";

test("healthy response contains only status and is never HTTP cached", async () => {
  const response = await createPublicHealth(async () => true)();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ok" });
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(PUBLIC_HEALTH_TIMEOUT_MS).toBe(2000);
});
test("database failures disclose no error details", async () => {
  for (const probe of [
    async () => false,
    async () => {
      throw new Error("private environment");
    },
  ]) {
    const response = await createPublicHealth(probe)();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "degraded" });
  }
});
test("hanging probes abort and return degraded within their deadline", async () => {
  let signal: AbortSignal | undefined;
  const response = await createPublicHealth(
    async (s) => {
      signal = s;
      return new Promise<boolean>(() => {});
    },
    Date.now,
    10,
  )();
  expect(signal?.aborted).toBe(true);
  expect(response.status).toBe(503);
});
test("coalesces concurrent probes and caches success and failure for 15 seconds", async () => {
  for (const result of [true, false]) {
    let calls = 0;
    let now = 0;
    const health = createPublicHealth(
      async () => {
        calls++;
        return result;
      },
      () => now,
    );
    await Promise.all([health(), health(), health()]);
    expect(calls).toBe(1);
    now = PUBLIC_HEALTH_CACHE_MS - 1;
    await health();
    expect(calls).toBe(1);
    now = PUBLIC_HEALTH_CACHE_MS;
    await health();
    expect(calls).toBe(2);
  }
});
