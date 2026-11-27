import { expect, test, mock, afterAll } from "bun:test";
import postgres from "postgres";
import { join } from "node:path";
import { requireIsolatedIngestion } from "./isolated-ingestion";
import { isDisposableDatabase } from "./disposable-db";

if (!isDisposableDatabase(process.env)) throw new Error("disposable_database_required");
for (const key of Object.keys(process.env)) {
  if (/SUPABASE|GITHUB_API_KEY/.test(key)) throw new Error("hosted_credentials_forbidden");
}
const socket = process.env.PGHOST;
if (!socket) throw new Error("disposable_database_required");
const sql = postgres({
  host: socket,
  port: Number(process.env.PGPORT),
  username: "postgres",
  database: "postgres",
  max: 1,
});
const identity =
  await sql`select current_setting('data_directory') as directory, inet_server_addr() as address`;
expect(identity[0]?.directory).toBe(join(socket, "data"));
expect(identity[0]?.address).toBeNull();
expect((await sql`select count(*)::int as n from public.radar_events`)[0]?.n).toBe(0);

// Only these two real SQL functions are exposed by the test-only adapter.
mock.module("../src/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    rpc: async (name: string, args: Record<string, unknown>) => {
      if (name === "api_rate_hit") {
        const rows =
          await sql`select public.api_rate_hit(${String(args._client)}, ${String(args._endpoint)}, ${String(args._tier)}) as data`;
        return { data: rows[0]?.data, error: null };
      }
      if (name === "ingest_radar_event") {
        const rows =
          await sql`select public.ingest_radar_event(${String(args._kind)}, ${args._query == null ? null : String(args._query)}, ${String(args._client)}) as data`;
        return { data: rows[0]?.data, error: null };
      }
      throw new Error("unapproved_test_rpc");
    },
  },
}));
// Router registration only is replaced; execute the unchanged production POST handler.
mock.module("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => options,
}));
const { Route } = await import("../src/routes/api/public/track");
const handler = (
  Route as unknown as {
    server: { handlers: { POST: (args: { request: Request }) => Promise<Response> } };
  }
).server.handlers.POST;
// The requests below send `cf-connecting-ip` as the Cloudflare edge would; trust it here only.
process.env["CLIENT_IP_SOURCE"] = "cloudflare";
const app = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: (request) => {
    if (new URL(request.url).pathname !== "/api/public/track" || request.method !== "POST")
      return new Response(null, { status: 404 });
    return handler({ request });
  },
});
const base = requireIsolatedIngestion({
  ...process.env,
  TRACK_ISOLATED_TESTS: "1",
  RADAR_ISOLATED_APP_DB: socket,
  TRACK_BASE_URL: `http://127.0.0.1:${app.port}`,
});
const originalFetch = globalThis.fetch;
let rejectedDestinations = 0;
globalThis.fetch = (async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.origin !== base) {
    rejectedDestinations++;
    throw new Error("external_network_forbidden");
  }
  return originalFetch(input, { ...init, redirect: "error" });
}) as typeof fetch;

afterAll(async () => {
  app.stop(true);
  globalThis.fetch = originalFetch;
  mock.restore();
  await sql.end();
});

test("real ingestion rejects external destinations before network access", async () => {
  await expect(fetch("https://example.invalid")).rejects.toThrow("external_network_forbidden");
  expect(rejectedDestinations).toBe(1);
});

test("real handler accepts and deduplicates HTTP visits, with disposable SQL read-back", async () => {
  const headers = {
    "content-type": "application/json",
    "user-agent": "r23-local",
    "cf-connecting-ip": "10.90.1.1",
  };
  for (const status of ["accepted", "duplicate"]) {
    const response = await fetch(`${base}/api/public/track`, {
      method: "POST",
      headers,
      body: JSON.stringify({ kind: "view" }),
    });
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ status });
  }
  expect(
    (await sql`select count(*)::int as n from public.radar_events where kind='view'`)[0]?.n,
  ).toBe(1);
  const rows = await sql`select visitor_id, fingerprint from public.radar_events`;
  expect(rows[0]?.visitor_id).toHaveLength(12);
  expect(rows[0]?.fingerprint).toHaveLength(64);
});

test("real ingestion rejects forged identifiers without adding events", async () => {
  const before = (await sql`select count(*)::int as n from public.radar_events`)[0]?.n;
  const response = await fetch(`${base}/api/public/track`, {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "10.90.1.2" },
    body: JSON.stringify({ kind: "view", visitor_id: "forged" }),
  });
  expect(response.status).toBe(400);
  expect((await sql`select count(*)::int as n from public.radar_events`)[0]?.n).toBe(before);
});

test("real database rate gate admits ten requests then refuses the eleventh", async () => {
  // One transaction prevents a wall-clock minute boundary from resetting the bucket.
  await sql.begin(async (tx) => {
    for (let i = 1; i <= 11; i++) {
      const rows =
        await tx`select public.api_rate_hit(repeat('a',64), 'track', 'anonymous') as result`;
      expect(rows[0]?.result.allowed).toBe(i <= 10);
      expect(rows[0]?.result.limit).toBe(10);
    }
  });
  const { hashApiKey } = await import("../src/lib/api-keys");
  const hash = await hashApiKey(`${new Date().toISOString().slice(0, 10)}|10.90.1.3`);
  await sql`insert into public.api_rate_limits(client_hash, endpoint, window_start, request_count) values (${hash}, 'track', date_trunc('minute', now()), 10)`;
  const response = await fetch(`${base}/api/public/track`, {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "10.90.1.3" },
    body: JSON.stringify({ kind: "view" }),
  });
  expect(response.status).toBe(429);
  expect(response.headers.get("x-ratelimit-limit")).toBe("10");
});

// Run the existing integration cases only after the launcher-owned DB identity and HTTP listener checks.
process.env.TRACK_ISOLATED_TESTS = "1";
process.env.RADAR_ISOLATED_APP_DB = socket;
process.env.TRACK_BASE_URL = base;
await import("../src/lib/analytics.ingestion.test");
