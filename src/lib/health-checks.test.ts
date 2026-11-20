import { describe, expect, test } from "bun:test";
import { classifyOutcomes, classifyProbe, overallStatus } from "./health-checks";
import {
  checkAuth,
  runHealthChecks,
  runHealthChecksWithin,
  type DueService,
  type HealthDeps,
} from "./health-checks.server";

const svc: DueService = { key: "auth", mode: "active", timeout_ms: 500, degraded_ms: 200 };
const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_PUBLISHABLE_KEY: "pk" };
const f = (impl: () => Promise<Response>) => impl as unknown as typeof fetch;

function deps(fetchImpl: typeof fetch, now?: () => number): HealthDeps {
  return { db: {} as never, env, fetch: fetchImpl, ...(now ? { now } : {}) };
}

describe("probe classification", () => {
  test("fast 200 is operational, slow 200 is degraded", () => {
    expect(classifyProbe({ ok: true, status: 200, ms: 50 }, 200).status).toBe("operational");
    const slow = classifyProbe({ ok: true, status: 200, ms: 900 }, 200);
    expect(slow).toEqual({ status: "degraded", latencyMs: 900, code: "slow_response" });
  });
  test("invalid credentials, 5xx and 429", () => {
    expect(classifyProbe({ ok: true, status: 401, ms: 5 }, 200)).toMatchObject({
      status: "down",
      code: "invalid_credentials",
    });
    expect(classifyProbe({ ok: true, status: 503, ms: 5 }, 200).code).toBe("server_error");
    expect(classifyProbe({ ok: true, status: 429, ms: 5 }, 200).status).toBe("degraded");
  });
  test("overall status", () => {
    expect(overallStatus(["operational", "degraded"])).toBe("degraded");
    expect(overallStatus(["operational", "down"])).toBe("down");
    expect(overallStatus(["unknown", "unknown"])).toBe("unknown");
    expect(overallStatus(["operational", "unknown"])).toBe("operational");
  });
});

describe("active auth check", () => {
  test("unavailable service (network error) is down", async () => {
    const r = await checkAuth(
      svc,
      deps(f(async () => Promise.reject(new TypeError("fetch failed")))),
    );
    expect(r).toMatchObject({ status: "down", code: "network_error" });
  });
  test("hanging service times out within the configured deadline", async () => {
    const start = Date.now();
    const r = await checkAuth(svc, deps(f(() => new Promise<Response>(() => {}))));
    expect(r).toMatchObject({ status: "down", code: "timeout" });
    expect(Date.now() - start).toBeLessThan(2_000);
  });
  test("slow response is degraded", async () => {
    let t = 0;
    const r = await checkAuth(
      svc,
      deps(
        f(async () => {
          t = 900;
          return new Response("{}", { status: 200 });
        }),
        () => t,
      ),
    );
    expect(r).toMatchObject({ status: "degraded", code: "slow_response" });
  });
  test("invalid credentials", async () => {
    const r = await checkAuth(svc, deps(f(async () => new Response("no", { status: 401 }))));
    expect(r).toMatchObject({ status: "down", code: "invalid_credentials" });
  });
  test("missing configuration is unknown and sends nothing", async () => {
    let called = false;
    const r = await checkAuth(svc, {
      db: {} as never,
      env: {},
      fetch: f(async () => {
        called = true;
        return new Response();
      }),
    });
    expect(r.status).toBe("unknown");
    expect(called).toBe(false);
  });
  test("never follows redirects", async () => {
    let redirect: RequestRedirect | undefined;
    await checkAuth(
      svc,
      deps(((_: string, init: RequestInit) => {
        redirect = init.redirect;
        return Promise.resolve(new Response("{}", { status: 200 }));
      }) as unknown as typeof fetch),
    );
    expect(redirect).toBe("error");
  });
});

describe("passive services use real outcomes", () => {
  test("no recent activity is unknown", () => {
    expect(classifyOutcomes([], 1000)).toMatchObject({
      status: "unknown",
      code: "no_recent_activity",
    });
  });
  test("all failed is down, some failed is degraded, all ok is operational", () => {
    expect(classifyOutcomes([{ ok: false, code: "http_500" }], 1000).status).toBe("down");
    expect(
      classifyOutcomes([{ ok: true }, { ok: false, code: "x" }, { ok: true }], 1000).status,
    ).toBe("degraded");
    expect(classifyOutcomes([{ ok: true }, { ok: true }], 1000).status).toBe("operational");
  });
  test("unsafe provider text never becomes the code", () => {
    expect(classifyOutcomes([{ ok: false, code: "<html>secret key xyz</html>" }], 1000).code).toBe(
      "failed",
    );
  });
});

describe("scheduler", () => {
  function db(due: DueService[], opts: { dueError?: boolean; recordError?: boolean } = {}) {
    const calls: { fn: string; args?: Record<string, unknown> }[] = [];
    return {
      calls,
      db: {
        rpc: async (fn: string, args?: Record<string, unknown>) => {
          calls.push({ fn, ...(args ? { args } : {}) });
          if (fn === "ops_services_due")
            return opts.dueError
              ? { data: null, error: { message: "down" } }
              : { data: due, error: null };
          if (fn === "ops_health_record")
            return opts.recordError
              ? { data: null, error: { message: "x" } }
              : { data: { event: null }, error: null };
          return { data: null, error: null };
        },
      } as never,
    };
  }

  test("a throwing check is isolated: recorded as unknown/monitor_error, others still run", async () => {
    const { db: d, calls } = db([
      { key: "a", mode: "active", timeout_ms: 500, degraded_ms: 100 },
      { key: "b", mode: "active", timeout_ms: 500, degraded_ms: 100 },
    ]);
    const r = await runHealthChecks(
      { db: d, env: {} },
      { source: "scheduled" },
      {
        a: async () => {
          throw new Error("bug");
        },
        b: async () => ({ status: "operational", latencyMs: 5, code: null }),
      },
    );
    expect(r.failures).toBe(1);
    const recs = calls.filter((c) => c.fn === "ops_health_record");
    expect(recs.map((c) => [c.args?.["_service"], c.args?.["_status"], c.args?.["_code"]])).toEqual(
      [
        ["a", "unknown", "monitor_error"],
        ["b", "operational", null],
      ],
    );
    expect(calls.some((c) => c.fn === "ops_error_record" && c.args?.["_category"] === "job")).toBe(
      true,
    );
  });

  test("schedule lookup failure throws so the job reports it", async () => {
    const { db: d } = db([], { dueError: true });
    await expect(runHealthChecks({ db: d, env: {} })).rejects.toThrow(
      "monitoring_schedule_unavailable",
    );
  });

  test("record failures are counted, not hidden", async () => {
    const { db: d } = db([{ key: "a", mode: "passive", timeout_ms: 500, degraded_ms: 100 }], {
      recordError: true,
    });
    const r = await runHealthChecks(
      { db: d, env: {} },
      { source: "scheduled" },
      {
        a: async () => ({ status: "unknown", latencyMs: null, code: "no_recent_activity" }),
      },
    );
    expect(r.failures).toBe(1);
  });

  test("passive services are recorded with source 'passive'; nothing due = no checks", async () => {
    const { db: d, calls } = db([{ key: "a", mode: "passive", timeout_ms: 500, degraded_ms: 100 }]);
    await runHealthChecks(
      { db: d, env: {} },
      { source: "manual" },
      {
        a: async () => ({ status: "operational", latencyMs: null, code: null }),
      },
    );
    expect(calls.find((c) => c.fn === "ops_health_record")?.args?.["_source"]).toBe("passive");
    const empty = db([]);
    const r = await runHealthChecks({ db: empty.db, env: {} });
    expect(r.checked).toEqual([]);
  });

  const slow = () => new Promise<never>(() => {});
  test("a slow check times out and is recorded as unknown/timeout, not healthy", async () => {
    const { db: d, calls } = db([
      { key: "a", mode: "active", timeout_ms: 15000, degraded_ms: 100 },
    ]);
    const r = await runHealthChecks(
      { db: d, env: {} },
      { source: "scheduled", checkTimeoutMs: 50 },
      { a: slow },
    );
    expect(r.checked[0]).toMatchObject({ status: "unknown", code: "timeout" });
    const rec = calls.find((c) => c.fn === "ops_health_record");
    expect(rec?.args?.["_status"]).toBe("unknown");
    expect(rec?.args?.["_code"]).toBe("timeout");
  });

  test("checks are capped at 3.5 s and the handler answers in under 4 s with all checks slow", async () => {
    const svcs = ["database", "auth", "ai_provider", "email", "webhooks"].map((key) => ({
      key,
      mode: "active" as const,
      timeout_ms: 15000,
      degraded_ms: 100,
    }));
    const { db: d, calls } = db(svcs);
    const fakes = Object.fromEntries(svcs.map((s) => [s.key, slow]));
    const t0 = Date.now();
    const r = await runHealthChecksWithin(
      { db: d, env: {} },
      { source: "scheduled" },
      undefined,
      undefined,
      fakes,
    );
    expect(Date.now() - t0).toBeLessThan(4000);
    expect(r.pending).not.toBe(true);
    expect(
      calls
        .filter((c) => c.fn === "ops_health_record")
        .every((c) => c.args?.["_code"] === "timeout"),
    ).toBe(true);
  }, 6000);

  test("a single timeout opens no incident (recorded as unknown, which the database never counts)", async () => {
    const { db: d, calls } = db([{ key: "a", mode: "active", timeout_ms: 500, degraded_ms: 100 }]);
    const r = await runHealthChecks(
      { db: d, env: {} },
      { source: "scheduled", checkTimeoutMs: 20 },
      { a: slow },
    );
    expect(r.checked[0]?.event).toBeNull();
    const st = calls.find((c) => c.fn === "ops_health_record")?.args?.["_status"];
    expect(["degraded", "down"]).not.toContain(st);
  });

  test("past the response budget the bounded remainder is handed to waitUntil", async () => {
    const { db: d } = db([{ key: "a", mode: "active", timeout_ms: 500, degraded_ms: 100 }]);
    const handed: Promise<unknown>[] = [];
    const r = await runHealthChecksWithin(
      { db: d, env: {} },
      { source: "scheduled", checkTimeoutMs: 200 },
      (p) => handed.push(p),
      20,
      { a: slow },
    );
    expect(r.pending).toBe(true);
    expect(handed).toHaveLength(1);
    await handed[0];
  });
});
