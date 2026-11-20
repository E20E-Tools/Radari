// Live: visitors cannot write, change, export or prune the audit log through the data API.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const env = (n: string) =>
  process.env[n] ||
  (readFileSync(".env", "utf8").match(new RegExp(`^${n}="?([^"\\n]+)"?`, "m"))?.[1] ?? "");
const URL_ = env("VITE_SUPABASE_URL");
const KEY = env("VITE_SUPABASE_PUBLISHABLE_KEY");
const live = Boolean(URL_ && KEY && process.env.RLS_LIVE !== "0");
const call = (method: string, path: string, body?: unknown) =>
  fetch(`${URL_}/rest/v1/${path}`, {
    method,
    headers: { apikey: KEY, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });

describe.skipIf(!live)("audit log is protected from visitors", () => {
  test("cannot insert a fake audit row", async () => {
    expect((await call("POST", "admin_activity", { action: "sign_in" })).ok).toBe(false);
  });
  test("cannot edit or delete audit rows", async () => {
    expect((await call("PATCH", "admin_activity?id=not.is.null", { action: "x" })).ok).toBe(false);
    expect((await call("DELETE", "admin_activity?id=not.is.null")).ok).toBe(false);
  });
  for (const [fn, body] of [
    [
      "audit_record",
      {
        _actor: "00000000-0000-0000-0000-000000000000",
        _action: "x",
        _target: "x",
        _outcome: "success",
      },
    ],
    ["log_client_signin", {}],
    ["audit_log_export", { _rows: 1 }],
    ["audit_prune", {}],
    ["admin_auth_events", {}],
  ] as const) {
    test(`cannot call ${fn}`, async () => {
      expect((await call("POST", `rpc/${fn}`, body)).ok).toBe(false);
    });
  }
});
