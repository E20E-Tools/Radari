import { beforeEach, expect, test } from "bun:test";
import { runProviderBatch } from "./ai-batch.server";
import { AI_SCOPE_INSTRUCTIONS } from "./ai-protection";
import { estimateTokens } from "./ai-usage";

let rpcs: { fn: string; args: Record<string, unknown> }[] = [];
let bodies: { model?: string; max_tokens: number; messages: { content: string }[] }[] = [];

const db = {
  from: () => ({
    select: () => ({
      eq: () => ({
        maybeSingle: async () => ({
          data: { base_url: "https://api.groq.com/openai/v1", model: "m" },
        }),
      }),
    }),
  }),
  rpc: async (fn: string, args: Record<string, unknown>) => {
    rpcs.push({ fn, args });
    if (fn.startsWith("ai_begin"))
      return {
        data: {
          ok: true,
          id: "g1",
          max_output_tokens: 1000,
          timeout_ms: 5000,
          log_prompts: false,
          remaining_today: 5,
        },
        error: null,
      };
    if (fn === "ai_hold_raise") return { data: { ok: true, hold_usd: 0.5 }, error: null };
    return { data: null, error: null };
  },
};

const sse = (text: string, finish = "stop") =>
  new Response(
    `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n` +
      `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: finish }] })}\n` +
      "data: [DONE]\n",
    { status: 200 },
  );

function fetcher(replies: (() => Response)[]) {
  let n = 0;
  return (async (_b: string, _p: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    return replies[n++]!();
  }) as never;
}

const base = {
  supabaseAdmin: db,
  userId: "00000000-0000-0000-0000-000000000000",
  requestKey: "cron-r-en-2026-11",
  inputChars: 100,
  ar: false,
  scheduled: true,
  failOnTruncation: true,
};

beforeEach(() => {
  rpcs = [];
  bodies = [];
  process.env["GROQ_API_KEY"] = "test-key";
});

test("three chunk calls share one reservation: one ai_begin, one ai_finish", async () => {
  let seenLimit = 0;
  const r = await runProviderBatch({
    ...base,
    plan: (max) => {
      seenLimit = max;
      return ["a", "b", "c"].map((s) => ({ system: s, user: "go" }));
    },
    fetcher: fetcher([() => sse("A"), () => sse("B"), () => sse("C")]),
  });
  expect(r.ok && r.texts).toEqual(["A", "B", "C"]);
  expect(seenLimit).toBe(1000);
  expect(bodies.length).toBe(3);
  expect(bodies.every((b) => b.max_tokens === 1000)).toBe(true);
  expect(rpcs.map((x) => x.fn)).toEqual([
    "ai_begin_attributed",
    "ai_hold_raise",
    "ai_finish_observed",
  ]);
  expect(rpcs[1]!.args["_calls"]).toBe(3);
  expect(rpcs[2]!.args["_status"]).toBe("ok");
  expect(rpcs[2]!.args["_output_chars"]).toBe(3);
});

test("a truncated chunk fails the whole batch and stops further calls", async () => {
  const r = await runProviderBatch({
    ...base,
    plan: () => ["a", "b", "c"].map((s) => ({ system: s, user: "go" })),
    fetcher: fetcher([() => sse("A"), () => sse("B", "length"), () => sse("C")]),
  });
  expect(r.ok).toBe(false);
  expect(!r.ok && r.code).toBe("truncated");
  expect(bodies.length).toBe(2);
  expect(rpcs.filter((x) => x.fn === "ai_finish_observed").length).toBe(1);
  expect(rpcs[2]!.args["_status"]).toBe("error");
  expect(String(rpcs[2]!.args["_error"])).toBe("truncated chunk=2/3");
});

test("a provider error on a later chunk returns no partial texts", async () => {
  const r = await runProviderBatch({
    ...base,
    plan: () => ["a", "b"].map((s) => ({ system: s, user: "go" })),
    fetcher: fetcher([() => sse("A"), () => new Response("boom", { status: 500 })]),
  });
  expect(r.ok).toBe(false);
  expect("texts" in r).toBe(false);
  expect(rpcs.map((x) => x.fn)).toEqual([
    "ai_begin_attributed",
    "ai_hold_raise",
    "ai_finish_observed",
  ]);
});

test("a blocked gate makes no provider call", async () => {
  const blocked = {
    ...db,
    rpc: async (fn: string, args: Record<string, unknown>) => {
      rpcs.push({ fn, args });
      return { data: { ok: false, code: "org_monthly_quota", retry_after: 0 }, error: null };
    },
  };
  const r = await runProviderBatch({
    ...base,
    supabaseAdmin: blocked,
    plan: () => [{ system: "a", user: "go" }],
    fetcher: fetcher([() => sse("A")]),
  });
  expect(!r.ok && r.code).toBe("org_monthly_quota");
  expect(bodies.length).toBe(0);
});

const sseUsage = (text: string, usage: unknown) =>
  new Response(
    `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n` +
      `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n` +
      `data: ${JSON.stringify({ choices: [], usage })}\n` +
      "data: [DONE]\n",
    { status: 200 },
  );

test("usage from both formats is summed across chunks under one reservation", async () => {
  const r = await runProviderBatch({
    ...base,
    plan: () => ["a", "b"].map((s) => ({ system: s, user: "go" })),
    fetcher: fetcher([
      () => sseUsage("A", { prompt_tokens: 100, completion_tokens: 10 }),
      () => sseUsage("B", { input_tokens: 50, output_tokens: 5 }),
    ]),
  });
  expect(r.ok).toBe(true);
  expect(bodies.every((b) => (b as never as { stream_options: unknown }).stream_options)).toBe(
    true,
  );
  const f = rpcs.find((x) => x.fn === "ai_finish_observed")!.args;
  expect([f["_tokens_in"], f["_tokens_out"], f["_estimated"]]).toEqual([150, 15, false]);
});

test("a chunk without usage is estimated and flags the whole run", async () => {
  await runProviderBatch({
    ...base,
    plan: () => ["a", "b"].map((s) => ({ system: s, user: "go" })),
    fetcher: fetcher([
      () => sseUsage("A", { prompt_tokens: 100, completion_tokens: 10 }),
      () => sse("BBBB"),
    ]),
  });
  const f = rpcs.find((x) => x.fn === "ai_finish_observed")!.args;
  expect(f["_estimated"]).toBe(true);
  expect(Number(f["_tokens_in"])).toBeGreaterThan(100);
  expect(f["_tokens_out"]).toBe(11);
});

test("a failed run still records the usage of calls already made", async () => {
  await runProviderBatch({
    ...base,
    plan: () => ["a", "b"].map((s) => ({ system: s, user: "go" })),
    fetcher: fetcher([
      () => sseUsage("A", { prompt_tokens: 30, completion_tokens: 3 }),
      () => new Response("no", { status: 500 }),
    ]),
  });
  const f = rpcs.find((x) => x.fn === "ai_finish_observed")!.args;
  expect([f["_status"], f["_tokens_in"], f["_tokens_out"], f["_calls"]]).toEqual([
    "error",
    30 + estimateTokens(AI_SCOPE_INSTRUCTIONS.length + 4),
    3,
    2,
  ]);
  expect(f["_estimated"]).toBe(true);
});

test("a single-call run raises its hold to include shared scope instructions", async () => {
  await runProviderBatch({
    ...base,
    plan: () => [{ system: "a", user: "go" }],
    fetcher: fetcher([() => sse("A")]),
  });
  expect(rpcs.map((x) => x.fn)).toEqual([
    "ai_begin_attributed",
    "ai_hold_raise",
    "ai_finish_observed",
  ]);
  expect(rpcs.find((x) => x.fn === "ai_hold_raise")?.args).toMatchObject({
    _input_chars: AI_SCOPE_INSTRUCTIONS.length + 4,
    _calls: 1,
  });
});

test("a multi-call hold covering every planned chunk is raised before any provider call", async () => {
  let callsBeforeRaise = -1;
  const watch = {
    ...db,
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === "ai_hold_raise") callsBeforeRaise = bodies.length;
      return db.rpc(fn, args);
    },
  };
  await runProviderBatch({
    ...base,
    supabaseAdmin: watch,
    plan: () => ["aa", "bb"].map((s) => ({ system: s, user: "go" })),
    fetcher: fetcher([() => sse("A"), () => sse("B")]),
  });
  expect(callsBeforeRaise).toBe(0);
  const raise = rpcs.find((x) => x.fn === "ai_hold_raise")!.args;
  expect(raise["_id"]).toBe("g1");
  expect(raise["_calls"]).toBe(2);
  expect(Number(raise["_input_chars"])).toBeGreaterThan(8);
});

test("a refused hold raise makes no provider call and releases the reservation", async () => {
  const refuse = {
    ...db,
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === "ai_hold_raise") {
        rpcs.push({ fn, args });
        return { data: { ok: false, code: "org_spend_limit", retry_after: 60 }, error: null };
      }
      return db.rpc(fn, args);
    },
  };
  const r = await runProviderBatch({
    ...base,
    supabaseAdmin: refuse,
    plan: () => ["a", "b"].map((s) => ({ system: s, user: "go" })),
    fetcher: fetcher([() => sse("A"), () => sse("B")]),
  });
  expect(!r.ok && r.code).toBe("org_spend_limit");
  expect(bodies.length).toBe(0);
  const f = rpcs.find((x) => x.fn === "ai_finish_observed")!.args;
  expect([f["_status"], f["_error"]]).toEqual(["cancelled", "hold_refused:org_spend_limit"]);
  // No provider call happened: known-zero usage, never an estimate from input_chars.
  expect(f).toMatchObject({
    _tokens_in: 0,
    _tokens_out: 0,
    _cost: 0,
    _calls: 0,
    _estimated: false,
  });
});

test("an empty plan settles with known-zero usage (no provider request)", async () => {
  const r = await runProviderBatch({ ...base, plan: () => [], fetcher: fetcher([]) });
  expect(r.ok).toBe(false);
  expect(bodies.length).toBe(0);
  const f = rpcs.find((x) => x.fn === "ai_finish_observed")!.args;
  expect(f).toMatchObject({ _tokens_in: 0, _tokens_out: 0, _cost: 0, _calls: 0 });
});

for (const where of ["plan", "raiseHold"] as const) {
  test(`thrown ${where} after admission settles once with explicit zero usage`, async () => {
    const throws = {
      ...db,
      rpc: async (fn: string, args: Record<string, unknown>) => {
        if (where === "raiseHold" && fn === "ai_hold_raise") throw new Error("synthetic");
        return db.rpc(fn, args);
      },
    };
    const r = await runProviderBatch({
      ...base,
      supabaseAdmin: throws,
      plan: () => {
        if (where === "plan") throw new Error("synthetic");
        return ["a", "b"].map((system) => ({ system, user: "go" }));
      },
      fetcher: fetcher([]),
    });
    expect(r).toMatchObject({ ok: false, code: "batch_error" });
    expect(bodies).toHaveLength(0);
    const finishes = rpcs.filter((x) => x.fn === "ai_finish_observed");
    expect(finishes).toHaveLength(1);
    expect(finishes[0]?.args).toMatchObject({
      _tokens_in: 0,
      _tokens_out: 0,
      _cost: 0,
      _calls: 0,
      _estimated: false,
    });
  });
}

test("first success then network failure records both attempts exactly once and returns no text", async () => {
  const r = await runProviderBatch({
    ...base,
    plan: () => ["a", "b"].map((system) => ({ system, user: "go" })),
    fetcher: fetcher([
      () => sseUsage("A", { prompt_tokens: 30, completion_tokens: 3 }),
      () => {
        throw new Error("network");
      },
    ]),
  });
  expect(r).toMatchObject({ ok: false, code: "network" });
  expect("texts" in r).toBe(false);
  expect(bodies).toHaveLength(2);
  const finishes = rpcs.filter((x) => x.fn === "ai_finish_observed");
  expect(finishes).toHaveLength(1);
  expect(finishes[0]?.args).toMatchObject({
    _tokens_in: 30 + estimateTokens(AI_SCOPE_INSTRUCTIONS.length + 4),
    _tokens_out: 3,
    _calls: 2,
    _estimated: true,
    _cost: null,
  });
});

test("retry response and successful retry count as two attempts, not two settlements", async () => {
  await runProviderBatch({
    ...base,
    plan: () => [{ system: "a", user: "go" }],
    fetcher: fetcher([
      () => new Response("retry", { status: 503 }),
      () => sseUsage("A", { prompt_tokens: 30, completion_tokens: 3 }),
    ]),
  });
  expect(bodies).toHaveLength(2);
  const finishes = rpcs.filter((x) => x.fn === "ai_finish_observed");
  expect(finishes).toHaveLength(1);
  expect(finishes[0]?.args).toMatchObject({
    _calls: 2,
    _tokens_in: 30 + estimateTokens(AI_SCOPE_INSTRUCTIONS.length + 4),
    _tokens_out: 3,
    _estimated: true,
  });
});

test("scheduled batch passes the model it actually calls into the reservation", async () => {
  const r = await runProviderBatch({
    ...base,
    plan: () => [{ system: "s", user: "u" }],
    fetcher: fetcher([() => sse("x")]),
  });
  expect(r.ok).toBe(true);
  const begin = rpcs.find((x) => x.fn === "ai_begin_attributed")!.args;
  expect(begin["_model"]).toBe("m");
  expect(bodies[0]!.model).toBe("m");
});

test("unpriced refusal returns a clear English message naming the model", async () => {
  const unpriced = {
    ...db,
    rpc: async (fn: string, args: Record<string, unknown>) => {
      rpcs.push({ fn, args });
      return {
        data: { ok: false, code: "model_unpriced", retry_after: 0, model: "vendor/no-price" },
        error: null,
      };
    },
  };
  const r = await runProviderBatch({
    ...base,
    supabaseAdmin: unpriced,
    plan: () => [{ system: "s", user: "u" }],
    fetcher: fetcher([]),
  });
  expect(r.ok).toBe(false);
  if (r.ok) return;
  expect(r.code).toBe("model_unpriced");
  expect(r.error).toContain('"vendor/no-price" has no price');
  expect(bodies.length).toBe(0);
});

test("a refused single-call full-payload hold settles zero and never fetches", async () => {
  const refuse = {
    ...db,
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === "ai_hold_raise")
        return { data: { ok: false, code: "org_spend_limit" }, error: null };
      return db.rpc(fn, args);
    },
  };
  const result = await runProviderBatch({
    ...base,
    supabaseAdmin: refuse,
    plan: () => [{ system: "scope", user: "question" }],
    fetcher: fetcher([]),
  });
  expect(result).toMatchObject({ ok: false, code: "org_spend_limit" });
  expect(bodies).toHaveLength(0);
  const finishes = rpcs.filter((x) => x.fn === "ai_finish_observed");
  expect(finishes).toHaveLength(1);
  expect(finishes[0]?.args).toMatchObject({ _tokens_in: 0, _tokens_out: 0, _cost: 0, _calls: 0 });
});
