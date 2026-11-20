import { beforeEach, describe, expect, test } from "bun:test";
import { recordError, resetSuppression, withJobMonitoring } from "./error-monitoring.server";

type Call = { fn: string; args: Record<string, unknown> };
function fakeRpc(error: { message: string } | null = null, throws = false) {
  const calls: Call[] = [];
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    if (throws) throw new Error("connection refused");
    return { data: null, error };
  };
  return { rpc, calls };
}
const env = { APP_ENV: "test" };

beforeEach(() => resetSuppression());

describe("server error recording", () => {
  test("stores a redacted, fingerprinted record", async () => {
    const { rpc, calls } = fakeRpc();
    const r = await recordError(
      {
        category: "api",
        severity: "high",
        module: "/api/x?token=abc",
        message: "failed with Bearer sk-abcdefghijklmnop for a@b.co",
        requestId: "req-1",
      },
      { rpc, env },
    );
    expect(r).toBe("stored");
    expect(calls[0]?.fn).toBe("ops_error_record");
    const a = calls[0]!.args;
    expect(String(a["_message"])).not.toContain("sk-abcdefghijklmnop");
    expect(String(a["_message"])).not.toContain("a@b.co");
    expect(a["_module"]).toBe("/api/x");
    expect(a["_trust"]).toBe("server");
    expect(a["_environment"]).toBe("test");
    expect(String(a["_fingerprint"])).toMatch(/^[0-9a-f]{32}$/);
  });

  test("a burst of the same error is suppressed locally (database still counts repeats)", async () => {
    const { rpc, calls } = fakeRpc();
    const input = {
      category: "server" as const,
      severity: "high" as const,
      module: "/",
      message: "x",
    };
    expect(await recordError(input, { rpc, env })).toBe("stored");
    expect(await recordError(input, { rpc, env })).toBe("suppressed");
    expect(calls.length).toBe(1);
  });

  test("monitoring failures never throw and report 'failed'", async () => {
    const bad = fakeRpc({ message: "permission denied" });
    expect(
      await recordError(
        { category: "server", severity: "low", module: "/", message: "a" },
        { rpc: bad.rpc, env },
      ),
    ).toBe("failed");
    const down = fakeRpc(null, true);
    expect(
      await recordError(
        { category: "server", severity: "low", module: "/", message: "b" },
        { rpc: down.rpc, env },
      ),
    ).toBe("failed");
  });

  test("job wrapper records the failure and still returns 500 (not swallowed)", async () => {
    const { rpc, calls } = fakeRpc();
    const res = await withJobMonitoring(
      "nightly",
      async () => {
        throw new Error("boom");
      },
      { rpc, env },
    );
    expect(res.status).toBe(500);
    expect(calls[0]?.args["_category"]).toBe("job");
    expect(calls[0]?.args["_module"]).toBe("job:nightly");
  });

  test("job wrapper records a 5xx job response", async () => {
    const { rpc, calls } = fakeRpc();
    const res = await withJobMonitoring("x", async () => new Response("", { status: 503 }), {
      rpc,
      env,
    });
    expect(res.status).toBe(503);
    expect(calls.length).toBe(1);
  });

  test("job wrapper leaves successful jobs alone", async () => {
    const { rpc, calls } = fakeRpc();
    const res = await withJobMonitoring("x", async () => Response.json({ ok: true }), { rpc, env });
    expect(res.status).toBe(200);
    expect(calls.length).toBe(0);
  });
});
