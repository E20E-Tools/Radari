// Live RLS tests as an anonymous visitor through the public data API (publishable key only).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

function env(name: string) {
  if (process.env[name]) return process.env[name]!;
  try {
    const m = readFileSync(".env", "utf8").match(new RegExp(`^${name}="?([^"\\n]+)"?`, "m"));
    return m?.[1] ?? "";
  } catch {
    return "";
  }
}
const URL_ = env("VITE_SUPABASE_URL");
const KEY = env("VITE_SUPABASE_PUBLISHABLE_KEY");
const live = Boolean(URL_ && KEY && process.env.RLS_LIVE !== "0");
const h = { apikey: KEY, "Content-Type": "application/json" };
const get = (path: string) => fetch(`${URL_}/rest/v1/${path}`, { headers: h });
const send = (method: string, path: string, body?: unknown) =>
  fetch(`${URL_}/rest/v1/${path}`, {
    method,
    headers: { ...h, Prefer: "return=representation" },
    body: body ? JSON.stringify(body) : undefined,
  });
const rpc = (fn: string, body: unknown) => send("POST", `rpc/${fn}`, body);

describe.skipIf(!live)("anonymous visitor permissions", () => {
  test("can read the published radar", async () => {
    const r = await get("radar_items_public?select=id,data");
    expect(r.status).toBe(200);
    expect(((await r.json()) as unknown[]).length).toBeGreaterThan(0);
  });
  test("published radar hides security status, experts, teams, review dates and notes", async () => {
    const rows = (await (await get("radar_items_public?select=data")).json()) as Array<{
      data: Record<string, unknown>;
    }>;
    for (const { data } of rows) {
      for (const k of ["securityStatus", "techChampion", "teamsUsing", "nextReviewDate"])
        expect(data[k]).toBeUndefined();
      for (const e of data.history ?? []) expect(e.note ?? e.noteAr).toBeUndefined();
      expect(data.name).toBeTruthy();
      expect(data.ring).toBeTruthy();
    }
  });
  test("cannot read full radar items", async () => {
    const r = await get("radar_items?select=data");
    expect(
      r.status === 401 || r.status === 403 || ((await r.json()) as unknown[]).length === 0,
    ).toBe(true);
  });
  test("cannot read full settings (public allowlist only)", async () => {
    expect((await get("radar_config?select=key")).status).not.toBe(200);
  });
  for (const t of [
    "ai_provider_settings",
    "admin_activity",
    "assistant_logs",
    "technology_requests",
    "user_follows",
    "user_roles",
    "admin_bootstrap",
    "radar_event_daily",
    "radar_event_limits",
    "radar_analytics_salt",
  ]) {
    test(`cannot read ${t}`, async () => {
      const r = await get(`${t}?select=*`);
      const rows = r.ok ? ((await r.json()) as unknown[]) : [];
      expect(rows.length).toBe(0);
    });
  }
  test("cannot write radar data", async () => {
    expect((await send("POST", "radar_items", { id: "rls-test", data: {} })).ok).toBe(false);
    const upd = await send("PATCH", "radar_config?key=eq.settings", { value: {} });
    expect(upd.ok ? ((await upd.json()) as unknown[]).length : 0).toBe(0);
    const del = await send("DELETE", "radar_items_public?id=neq.");
    expect(del.ok ? ((await del.json()) as unknown[]).length : 0).toBe(0);
  });
  test("cannot write raw events directly (only via the ingestion endpoint)", async () => {
    expect((await send("POST", "radar_events", { kind: "view", visitor_id: "rls" })).ok).toBe(
      false,
    );
    expect(
      (await rpc("ingest_radar_event", { _kind: "view", _query: null, _client: "x" })).ok,
    ).toBe(false);
  });
  for (const [fn, body] of [
    ["set_user_role", { _target: "00000000-0000-4000-8000-000000000000", _role: "admin" }],
    ["admin_list_users", {}],
    ["bootstrap_admin", { _user_id: "00000000-0000-4000-8000-000000000000" }],
    ["has_role", { _user_id: "00000000-0000-4000-8000-000000000000", _role: "admin" }],
    ["submit_technology_request", { _kind: "add", _item_id: null, _payload: {} }],
    [
      "review_technology_request",
      { _id: "00000000-0000-4000-8000-000000000000", _decision: "approved", _note: "" },
    ],
  ] as const) {
    test(`cannot call ${fn}`, async () => {
      expect((await rpc(fn, body)).ok).toBe(false);
    });
  }
});
