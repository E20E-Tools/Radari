import { afterAll, beforeEach, expect, mock, test } from "bun:test";

let allowed = true;
let serviceError: { message: string } | null = null;
let claims = true;
let started = 0;
let settled = 0;
let keepAlive = 0;
let delay = false;
const userId = "11111111-1111-4111-8111-111111111111";
mock.module("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: {
      getClaims: async () => ({ data: claims ? { claims: { sub: userId } } : null, error: null }),
    },
    rpc: async () => ({ error: serviceError }),
  }),
}));
mock.module("./features.server", () => ({
  requireFeature: async (key: string) => {
    expect(key).toBe("ai_assistant");
    if (!allowed) throw Error("feature_disabled");
  },
}));
mock.module("./assistant-run.server", () => ({
  runAssistant: async (
    _data: unknown,
    context: { userId: string },
    options: { signal: AbortSignal; onProgress: (s: string) => void },
  ) => {
    expect(context.userId).toBe(userId);
    started++;
    try {
      options.onProgress("generating");
      if (delay)
        await new Promise<void>((resolve) => {
          if (options.signal.aborted) resolve();
          else options.signal.addEventListener("abort", () => resolve(), { once: true });
        });
      return {
        ok: true,
        reply: "First token",
        refs: [],
        logId: null,
        evidence: false,
        latencyMs: 1,
        remainingToday: 4,
      };
    } finally {
      settled++;
    }
  },
}));
const { assistantStreamResponse } = await import("./assistant-api.server");
const { consumeAssistantStream } = await import("./assistant-wire");
const env = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_PUBLISHABLE_KEY };
beforeEach(() => {
  allowed = true;
  claims = true;
  serviceError = null;
  started = 0;
  settled = 0;
  keepAlive = 0;
  delay = false;
  process.env.SUPABASE_URL = "http://isolated.invalid";
  process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
});
afterAll(() => {
  if (env.url === undefined) delete process.env.SUPABASE_URL;
  else process.env.SUPABASE_URL = env.url;
  if (env.key === undefined) delete process.env.SUPABASE_PUBLISHABLE_KEY;
  else process.env.SUPABASE_PUBLISHABLE_KEY = env.key;
});
function request(auth = true, body?: string, origin = "https://radar.test") {
  const req = new Request("https://radar.test/api/assistant", {
    method: "POST",
    headers: { Origin: origin, ...(auth ? { Authorization: "Bearer synthetic.test.token" } : {}) },
    body:
      body ??
      JSON.stringify({
        lang: "en",
        requestId: "request-test-123",
        messages: [{ role: "user", content: "What does Adopt mean?" }],
      }),
  });
  Object.assign(req, {
    waitUntil: (_task: Promise<unknown>) => {
      keepAlive++;
    },
  });
  return req;
}
test("anonymous and invalid claims cannot spend", async () => {
  expect((await assistantStreamResponse(request(false))).status).toBe(401);
  claims = false;
  expect((await assistantStreamResponse(request())).status).toBe(401);
  expect(started).toBe(0);
});
test("disabled feature and denied service refuse before model", async () => {
  allowed = false;
  expect((await assistantStreamResponse(request())).status).toBe(403);
  allowed = true;
  serviceError = { message: "permission_denied" };
  expect((await assistantStreamResponse(request())).status).toBe(403);
  expect(started).toBe(0);
});
test("cross-origin and oversized invalid history refuse", async () => {
  expect(
    (await assistantStreamResponse(request(true, undefined, "https://elsewhere.test"))).status,
  ).toBe(403);
  expect((await assistantStreamResponse(request(true, "x".repeat(220001)))).status).toBe(400);
  expect(started).toBe(0);
});
test("real HTTP boundary sends progress only and the answer in the terminal event", async () => {
  const response = await assistantStreamResponse(request());
  const phases: string[] = [];
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const raw = await response.clone().text();
  expect(raw).not.toContain('"type":"delta"');
  expect(raw).not.toContain('"type":"text"');
  const result = await consumeAssistantStream(response, new AbortController().signal, (s) =>
    phases.push(s),
  );
  expect(phases).toEqual(["generating"]);
  expect(result).toMatchObject({ ok: true, remainingToday: 4 });
  expect(keepAlive).toBe(1);
  expect(settled).toBe(1);
});
test("stream cancellation awaits shared lifecycle settlement", async () => {
  delay = true;
  const response = await assistantStreamResponse(request());
  const reader = response.body?.getReader();
  if (!reader) throw Error("stream missing");
  await reader.read();
  await reader.read();
  expect(settled).toBe(0);
  await reader.cancel();
  expect(settled).toBe(1);
  expect(started).toBe(1);
  expect(keepAlive).toBe(1);
});
