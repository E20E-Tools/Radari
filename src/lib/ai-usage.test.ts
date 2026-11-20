import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { estimateTokens, readUsage, UsageTally, usageFields, usageFromEvent } from "./ai-usage";
import { applySseLine, type StreamResult } from "./assistant-stream";
import { extractJson } from "./ai-json.server";
import { budgetMessage } from "./ai-budget";

test("standard format: prompt_tokens / completion_tokens", () => {
  expect(readUsage({ prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 })).toEqual({
    tokensIn: 120,
    tokensOut: 30,
    cost: null,
  });
});

test("alternative format: input_tokens / output_tokens", () => {
  expect(readUsage({ input_tokens: 80, output_tokens: 20 })).toEqual({
    tokensIn: 80,
    tokensOut: 20,
    cost: null,
  });
});

test("a missing side is derived from total_tokens", () => {
  expect(readUsage({ prompt_tokens: 100, total_tokens: 140 })?.tokensOut).toBe(40);
  expect(readUsage({ output_tokens: 10, total_tokens: 15 })?.tokensIn).toBe(5);
});

test("missing, partial or invalid usage reads as null, never zero", () => {
  for (const u of [
    null,
    undefined,
    {},
    { prompt_tokens: 5 },
    { input_tokens: -1, output_tokens: 2 },
    "x",
  ])
    expect(readUsage(u)).toBeNull();
});

test("streamed events: chat chunk usage and Responses response.completed usage", () => {
  expect(
    usageFromEvent({ choices: [], usage: { prompt_tokens: 3, completion_tokens: 4 } })?.tokensOut,
  ).toBe(4);
  expect(
    usageFromEvent({
      type: "response.completed",
      response: { usage: { input_tokens: 9, output_tokens: 2 } },
    })?.tokensIn,
  ).toBe(9);
  expect(usageFromEvent({ choices: [{ delta: { content: "x" } }] })).toBeNull();
});

test("missing usage is estimated from characters and flagged", () => {
  expect(usageFields(null, 400, 41)).toEqual({
    tokensIn: 100,
    tokensOut: 11,
    cost: null,
    tokensEstimated: true,
    requestIds: [],
    calls: 1,
  });
  expect(estimateTokens(0)).toBe(0);
});

test("reported usage is recorded as-is and not flagged", () => {
  expect(usageFields({ tokensIn: 7, tokensOut: 8, cost: 0.01 }, 9999, 9999)).toEqual({
    tokensIn: 7,
    tokensOut: 8,
    cost: 0.01,
    tokensEstimated: false,
    requestIds: [],
    calls: 1,
  });
});

test("a tally mixing reported and missing calls sums both and flags the total", () => {
  const t = new UsageTally();
  t.add({ tokensIn: 10, tokensOut: 5, cost: null }, 0, 0);
  t.add(null, 40, 8);
  expect(t.fields()).toEqual({
    tokensIn: 20,
    tokensOut: 7,
    cost: null,
    tokensEstimated: true,
    requestIds: [],
    calls: 2,
  });
  expect(new UsageTally().fields()).toEqual({});
});

test("assistant stream keeps usage in either format", () => {
  for (const usage of [
    { prompt_tokens: 11, completion_tokens: 3 },
    { input_tokens: 11, output_tokens: 3 },
  ]) {
    const r: StreamResult = { out: "", finish: "", usage: null, failure: "" };
    applySseLine(`data: ${JSON.stringify({ choices: [], usage })}`, r);
    expect(readUsage(r.usage)).toEqual({ tokensIn: 11, tokensOut: 3, cost: null });
  }
});

// Every AI entry point that closes a reservation passes usage (reported or estimated) to ai_finish.
test("every direct finishAi caller passes usage fields", () => {
  const files = {
    "assistant-run.server.ts": /tally\.fields\(\)/,
    "ai-batch.server.ts": /tally\.fields\(\)/,
  };
  for (const [f, re] of Object.entries(files)) {
    const src = readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
    const calls = src.split("finishAi(").length - 1;
    expect(calls).toBeGreaterThan(0);
    expect(re.test(src)).toBe(true);
  }
  // Insights, committee summary and monthly review go through the shared batch runner.
  for (const f of [
    "ai-insights.functions.ts",
    "committee-reports.functions.ts",
    "monthly-review.server.ts",
  ]) {
    const src = readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
    expect(/runProvider(Text|Batch)\(/.test(src)).toBe(true);
    expect(src.includes("finishAi(")).toBe(false);
  }
  // Request advice uses runJsonAi.
  const advice = readFileSync(new URL("./request-advice.server.ts", import.meta.url), "utf8");
  expect(advice.includes("runJsonAi")).toBe(true);
});

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("placement and request advice use the configured provider runner, never the paid gateway", () => {
  for (const f of ["ai-json.server.ts", "ai-classify.functions.ts"]) {
    const src = readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
    expect(src.includes("ai.gateway.lovable.dev")).toBe(false);
    expect(src.includes("LOVABLE_API_KEY")).toBe(false);
  }
  const json = readFileSync(new URL("./ai-json.server.ts", import.meta.url), "utf8");
  expect(json.includes("runProviderText(")).toBe(true);
  const classify = readFileSync(new URL("./ai-classify.functions.ts", import.meta.url), "utf8");
  expect(classify.includes("runJsonAi")).toBe(true);
});

test("JSON runner extracts an object from fenced or chatty replies", () => {
  expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  expect(extractJson('Sure: {"a":2} done')).toEqual({ a: 2 });
  expect(() => extractJson("no json")).toThrow();
});

test("unpriced-model refusal names the model", () => {
  const m = budgetMessage("model_unpriced", 0, "vendor/new-model");
  expect(m).toContain("vendor/new-model");
  expect(m).toContain("no price");
  expect(budgetMessage("model_unpriced")).toContain("no price");
});
