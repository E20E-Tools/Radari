import { describe, expect, test } from "bun:test";
import {
  createVersionChecker,
  fetchServedBuildId,
  isStaleBuildError,
  MIN_GAP_MS,
  parseVersionPayload,
  VISIBLE_INTERVAL_MS,
} from "./version-check";

function setup(served: string | null | Error, online = true) {
  let t = 1_000_000;
  const calls: string[] = [];
  const shown: string[] = [];
  const c = createVersionChecker({
    currentId: "build-a",
    fetchId: async () => {
      calls.push("fetch");
      if (served instanceof Error) throw served;
      return served;
    },
    onNewVersion: (id) => shown.push(id),
    now: () => t,
    isOnline: () => online,
  });
  return { c, calls, shown, advance: (ms: number) => (t += ms) };
}

describe("new-version check", () => {
  test("different served ID shows the notice once", async () => {
    const s = setup("build-b");
    await s.c.check();
    await s.c.check({ force: true });
    expect(s.shown).toEqual(["build-b"]);
  });
  test("same ID, missing ID or fetch error never shows the notice", async () => {
    for (const v of ["build-a", null, new Error("offline")] as const) {
      const s = setup(v);
      await s.c.check();
      expect(s.shown).toEqual([]);
    }
  });
  test("offline skips the request entirely", async () => {
    const s = setup("build-b", false);
    await s.c.check({ force: true });
    expect(s.calls).toEqual([]);
  });
  test("focus checks are throttled to one per 30 seconds", async () => {
    const s = setup("build-a");
    await s.c.check();
    await s.c.check();
    s.advance(MIN_GAP_MS - 1);
    await s.c.check();
    expect(s.calls.length).toBe(1);
    s.advance(1);
    await s.c.check();
    expect(s.calls.length).toBe(2);
  });
  test("visible interval checks at most every 10 minutes", async () => {
    const s = setup("build-a");
    await s.c.tick();
    s.advance(VISIBLE_INTERVAL_MS - 1);
    await s.c.tick();
    expect(s.calls.length).toBe(1);
    s.advance(1);
    await s.c.tick();
    expect(s.calls.length).toBe(2);
  });
  test("stale-build failure (forced) bypasses the throttle", async () => {
    const s = setup("build-a");
    await s.c.check();
    await s.c.check({ force: true });
    expect(s.calls.length).toBe(2);
  });
});

describe("payload and error parsing", () => {
  test("accepts only a short opaque build ID", () => {
    expect(parseVersionPayload({ buildId: "lx2k9-abc123" })).toBe("lx2k9-abc123");
    expect(parseVersionPayload({ buildId: "<script>" })).toBeNull();
    expect(parseVersionPayload({ buildId: "x".repeat(65) })).toBeNull();
    expect(parseVersionPayload("build")).toBeNull();
  });
  test("recognises stale server-function failures only", () => {
    expect(isStaleBuildError({ status: 404 })).toBe(true);
    expect(isStaleBuildError(new Error("Server function not found"))).toBe(true);
    expect(isStaleBuildError(new Error("HTTP 404"))).toBe(true);
    expect(isStaleBuildError(new Error("Unauthorized"))).toBe(false);
    expect(isStaleBuildError(null)).toBe(false);
  });
  test("fetch helper returns null on HTTP error and network failure", async () => {
    const bad = (async () => new Response("x", { status: 500 })) as unknown as typeof fetch;
    const down = (async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    const ok = (async () => Response.json({ buildId: "b2" })) as unknown as typeof fetch;
    expect(await fetchServedBuildId(bad)).toBeNull();
    expect(await fetchServedBuildId(down)).toBeNull();
    expect(await fetchServedBuildId(ok)).toBe("b2");
  });
});

describe("stale-build signal", () => {
  test("listeners receive whether the signal is definite", async () => {
    const { onStaleBuildSuspected, reportStaleBuildSuspected } = await import("./version-check");
    const got: boolean[] = [];
    const off = onStaleBuildSuspected((d) => got.push(d));
    reportStaleBuildSuspected(true);
    reportStaleBuildSuspected(false);
    off();
    reportStaleBuildSuspected(true);
    expect(got).toEqual([true, false]);
  });
});

describe("hung request", () => {
  test("a request that never answers is abandoned and later checks still run", async () => {
    const { fetchServedBuildId } = await import("./version-check");
    let signal: AbortSignal | undefined;
    const hang = ((_u: string, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return new Promise((_r, reject) =>
        signal?.addEventListener("abort", () => reject(new Error("aborted"))),
      );
    }) as unknown as typeof fetch;
    const p = fetchServedBuildId(hang);
    expect(signal).toBeDefined();
    expect(signal!.aborted).toBe(false);
    // The helper passes a timeout signal; aborting it resolves to null rather than hanging.
    (signal as AbortSignal & { dispatchEvent: (e: Event) => boolean }).dispatchEvent(
      new Event("abort"),
    );
    expect(await p).toBeNull();
  });
});
