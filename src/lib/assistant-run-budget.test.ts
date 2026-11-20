import { beforeEach, expect, mock, test } from "bun:test";

// Shared assistant runner: full-payload hold before any paid call, provider abort on Stop/disconnect,
// settlement exactly once, and no answer text before settlement. Database, provider and guards are faked.
type Call = { fn: string; args: Record<string, unknown> };
const S = {
  admin: [] as Call[],
  fetched: 0,
  raise: true,
  providerAborted: false,
  mode: "ok" as "ok" | "hang" | "retry" | "retry-network",
  finishFails: false,
  configThrows: false,
};

const items = [{ id: "t1", data: { name: "Kubernetes", quadrant: "tools", ring: "adopt" } }];
function builder(table: string) {
  const rows = () =>
    table === "ai_provider_settings"
      ? [{ base_url: "https://api.groq.com/openai/v1", model: "llama-test", speed: "fast" }]
      : table === "radar_items_public"
        ? items
        : table === "radar_config"
          ? [{ key: "categories", value: [{ id: "tools", name: "Tools" }] }]
          : [{ id: "00000000-0000-4000-8000-000000000001" }];
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "limit", "order", "update"]) q[m] = () => q;
  q["in"] = () => {
    if (table === "radar_config" && S.configThrows) throw new Error("synthetic config failure");
    return q;
  };
  q["insert"] = () => ({
    select: () => ({ maybeSingle: async () => ({ data: { id: "l1" }, error: null }) }),
  });
  q["maybeSingle"] = async () => ({ data: rows()[0] ?? null, error: null });
  q["then"] = (r: (v: unknown) => unknown) =>
    Promise.resolve({ data: rows(), error: null }).then(r);
  return q;
}
const supabaseAdmin = {
  from: builder,
  rpc: async (fn: string, args: Record<string, unknown>) => {
    S.admin.push({ fn, args });
    if (fn.startsWith("ai_begin"))
      return {
        data: {
          ok: true,
          id: "g1",
          max_output_tokens: 200,
          timeout_ms: 5000,
          log_prompts: false,
          remaining_today: 4,
        },
        error: null,
      };
    if (fn === "ai_hold_raise")
      return {
        data: S.raise
          ? { ok: true, hold_usd: 0.01 }
          : { ok: false, code: "org_spend_limit", retry_after: 60 },
        error: null,
      };
    if (fn === "ai_finish_observed")
      return S.finishFails
        ? { data: null, error: { code: "57014", message: "synthetic" } }
        : { data: true, error: null };
    return { data: null, error: null };
  },
};
mock.module("@/integrations/supabase/client.server", () => ({ supabaseAdmin }));
mock.module("@/lib/ai-protection.server", () => ({
  requireAiAccount: async () => null,
  guardAiText: async () => null,
}));
mock.module("./auth-rate.server", () => ({ requireAuthRate: async () => undefined }));
const realEndpoint = await import("./ai-endpoint");
mock.module("@/lib/ai-endpoint", () => ({
  ...realEndpoint,
  safeProviderFetch: async (_b: string, _p: string, init: RequestInit) => {
    S.fetched++;
    if (S.mode.startsWith("retry") && S.fetched === 1)
      return new Response("retry", { status: 503 });
    if (S.mode === "retry-network") throw new Error("unknown network outcome");
    const signal = init.signal as AbortSignal;
    signal.addEventListener("abort", () => (S.providerAborted = true), { once: true });
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(
          enc.encode(
            `data: ${JSON.stringify({ choices: [{ delta: { content: "Kubernetes is adopted." } }] })}\n\n`,
          ),
        );
        if (S.mode === "ok" || S.mode === "retry") {
          c.enqueue(
            enc.encode(
              `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 5, completion_tokens: 4 } })}\n\n`,
            ),
          );
          c.enqueue(enc.encode("data: [DONE]\n\n"));
          c.close();
        } else
          signal.addEventListener(
            "abort",
            () => c.error(new DOMException("aborted", "AbortError")),
            { once: true },
          );
      },
    });
    return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
  },
}));
process.env["GROQ_API_KEY"] = "gsk_test";
const { runAssistant } = await import("./assistant-run.server");

const ctx = {
  supabase: { from: builder, rpc: async () => ({ data: true, error: null }) } as never,
  userId: "u1",
};
const data = {
  lang: "en" as const,
  requestId: "req-00000001",
  messages: [{ role: "user" as const, content: "Is Kubernetes in adopt?" }],
};
const finishes = () => S.admin.filter((c) => c.fn === "ai_finish_observed");

beforeEach(() =>
  Object.assign(S, {
    admin: [],
    fetched: 0,
    raise: true,
    providerAborted: false,
    mode: "ok",
    finishFails: false,
    configThrows: false,
  }),
);

test("hold is raised to the full provider payload (instructions + context + turns) before the paid call", async () => {
  const res = await runAssistant(data, ctx);
  expect(res.ok).toBe(true);
  const begin = S.admin.find((c) => c.fn.startsWith("ai_begin"));
  const raise = S.admin.find((c) => c.fn === "ai_hold_raise");
  const userChars = data.messages[0]!.content.length;
  expect(begin?.args["_input_chars"]).toBe(userChars);
  expect(Number(raise?.args["_input_chars"])).toBeGreaterThan(userChars + 200);
  expect(S.admin.findIndex((c) => c.fn === "ai_hold_raise")).toBeLessThan(
    S.admin.findIndex((c) => c.fn === "ai_finish_observed"),
  );
  expect(finishes()).toHaveLength(1);
});

test("a refused reservation increase makes no paid call and releases the hold once", async () => {
  S.raise = false;
  const res = await runAssistant(data, ctx);
  expect(res).toMatchObject({ ok: false, code: "org_spend_limit" });
  expect(S.fetched).toBe(0);
  expect(finishes()).toHaveLength(1);
  expect(finishes()[0]?.args["_status"]).toBe("cancelled");
});

test("Stop/disconnect aborts the provider and settles exactly once as cancelled; no text crosses", async () => {
  S.mode = "hang";
  const stop = new AbortController();
  const phases: string[] = [];
  const run = runAssistant(data, ctx, {
    signal: stop.signal,
    onProgress: (p) => {
      phases.push(p);
      if (p === "generating") stop.abort();
    },
  });
  const res = await run;
  expect(res.ok).toBe(false);
  expect(S.providerAborted).toBe(true);
  expect(finishes()).toHaveLength(1);
  expect(finishes()[0]?.args["_status"]).toBe("cancelled");
  expect(phases).toEqual(["checking", "generating"]);
});

/** Known-zero usage: explicit zeros stop ai_finish estimating tokens/spend from input_chars. */
const ZERO = {
  _tokens_in: 0,
  _tokens_out: 0,
  _cost: 0,
  _calls: 0,
  _estimated: false,
  _output_chars: 0,
};

test("refused hold records explicit zero tokens, cost and calls", async () => {
  S.raise = false;
  await runAssistant(data, ctx);
  expect(finishes()[0]?.args).toMatchObject({ ...ZERO, _error: "hold_refused:org_spend_limit" });
});

test("abort before the provider fetch records known-zero usage and never fetches", async () => {
  const stop = new AbortController();
  // Abort after admission (when the hold is raised) but before the paid request.
  const orig = supabaseAdmin.rpc;
  supabaseAdmin.rpc = async (fn, args) => {
    const r = await orig(fn, args);
    if (fn === "ai_hold_raise") stop.abort();
    return r;
  };
  try {
    const res = await runAssistant(data, ctx, { signal: stop.signal });
    expect(res.ok).toBe(false);
  } finally {
    supabaseAdmin.rpc = orig;
  }
  expect(S.fetched).toBe(0);
  expect(finishes()).toHaveLength(1);
  expect(finishes()[0]?.args).toMatchObject({
    ...ZERO,
    _status: "cancelled",
    _error: "cancelled_before_provider",
  });
});

test("a thrown pre-provider error records known-zero usage", async () => {
  S.configThrows = true;
  const res = await runAssistant(data, ctx);
  expect(res.ok).toBe(false);
  expect(S.fetched).toBe(0);
  expect(finishes()).toHaveLength(1);
  expect(finishes()[0]?.args).toMatchObject({
    ...ZERO,
    _error: "assistant_internal_before_provider",
  });
});

test("once the provider was contacted, unknown usage stays estimated (never fabricated zero)", async () => {
  S.mode = "hang";
  const stop = new AbortController();
  await runAssistant(data, ctx, {
    signal: stop.signal,
    onProgress: (p) => p === "generating" && stop.abort(),
  });
  const a = finishes()[0]!.args;
  expect(a["_calls"]).toBe(1);
  expect(a["_cost"]).toBeNull();
  expect(Number(a["_tokens_in"])).toBeGreaterThan(0);
});

test("settlement failure after generation: no answer text or success leaves the runner", async () => {
  S.finishFails = true;
  const phases: string[] = [];
  const res = await runAssistant(data, ctx, { onProgress: (p) => phases.push(p) });
  expect(S.fetched).toBe(1);
  // finishAi retries once, then reports failure.
  expect(finishes()).toHaveLength(2);
  expect(res.ok).toBe(false);
  expect(JSON.stringify(res)).not.toContain("Kubernetes is adopted");
  expect("reply" in res).toBe(false);
});

for (const mode of ["retry", "retry-network"] as const) {
  test(`assistant ${mode} retains both attempted calls with one settlement`, async () => {
    S.mode = mode;
    const result = await runAssistant(data, ctx);
    expect(S.fetched).toBe(2);
    expect(result.ok).toBe(mode === "retry");
    expect(finishes()).toHaveLength(1);
    expect(finishes()[0]?.args).toMatchObject({ _calls: 2, _estimated: true, _cost: null });
    expect(Number(finishes()[0]?.args["_tokens_in"])).toBeGreaterThan(5);
    if (!result.ok) expect("reply" in result).toBe(false);
  });
}
