import { expect, test } from "bun:test";
import { handleTrendsJob, TRENDS_SCHEDULE } from "./ai-trends-job";
import { refreshTrends } from "./ai-trends-refresh";
test("weekly descriptor is a single Monday UTC callback, not an activation", () => {
  expect(TRENDS_SCHEDULE.cron).toBe("17 5 * * 1");
  expect(TRENDS_SCHEDULE.targetPath).toBe("/api/public/jobs/ai-trends");
});
test("untrusted schedule requests do not check service or invoke AI", async () => {
  let calls = 0;
  const response = await handleTrendsJob(new Request("https://fixture.invalid"), {
    authenticate: async () => new Response("Denied", { status: 401 }),
    allowed: async () => {
      calls++;
      return true;
    },
    refresh: async () => {
      calls++;
    },
  });
  expect(response.status).toBe(401);
  expect(calls).toBe(0);
});
test("disabled service never runs the scheduled refresh", async () => {
  let calls = 0;
  const response = await handleTrendsJob(new Request("https://fixture.invalid"), {
    authenticate: async () => null,
    allowed: async () => false,
    refresh: async () => {
      calls++;
    },
  });
  expect(await response.json()).toEqual({ ok: true, skipped: "feature_disabled" });
  expect(calls).toBe(0);
});
test("authenticated local scheduler passes Monday UTC key to the real refresh boundary", async () => {
  let captured: unknown;
  const response = await handleTrendsJob(new Request("https://fixture.invalid"), {
    authenticate: async () => null,
    allowed: async () => true,
    refresh: () =>
      refreshTrends(
        {
          claim: async (...args) => {
            captured = args;
            return { ok: false, code: "weekly_disabled" };
          },
          loadItems: async () => {
            throw new Error("Must not read");
          },
          generate: async () => {
            throw new Error("Must not spend");
          },
          finish: async () => {
            throw new Error("Must not write");
          },
        },
        { scheduled: true, requestId: "scheduled", now: new Date("2026-11-09T05:17:00Z") },
      ),
  });
  expect(captured).toEqual(["cron-trends-en-2026-11-09", true, "2026-11-09"]);
  expect(await response.json()).toEqual({ ok: true, skipped: "weekly_disabled" });
});
