import { expect, test } from "bun:test";
import {
  costFilters,
  priceInput,
  thresholdsInput,
  providerFromUrl,
  remainingBudget,
  spendWarnings,
  costCsv,
  type CostReport,
} from "./ai-cost";
import { readUsage, usageFromEvent, UsageTally } from "./ai-usage";

test("provider attribution uses exact HTTPS host without credentials or ports", () => {
  expect(providerFromUrl("https://api.groq.com/openai/v1")).toBe("groq");
  expect(providerFromUrl("https://openrouter.ai/api/v1")).toBe("openrouter");
  expect(providerFromUrl("https://ai.gateway.lovable.dev/v1/responses")).toBe("ai_gateway");
  for (const url of [
    "http://api.groq.com",
    "https://api.groq.com.evil.test",
    "https://u:p@api.groq.com",
    "https://api.groq.com:8080",
    "oops",
  ])
    expect(providerFromUrl(url)).toBeUndefined();
});
test("negative and nonfinite provider costs stay unknown, explicit zero is known", () => {
  for (const cost of [-1, NaN, Infinity])
    expect(readUsage({ input_tokens: 1, output_tokens: 1, cost })?.cost).toBeNull();
  expect(readUsage({ input_tokens: 1, output_tokens: 1, cost: 0 })?.cost).toBe(0);
});
test("safe provider request identifiers survive without response content", () => {
  const t = new UsageTally();
  t.add(
    usageFromEvent({
      response: { id: "resp-123", usage: { input_tokens: 10, output_tokens: 5, cost: 0.03 } },
    }),
    0,
    0,
  );
  t.add(
    usageFromEvent({
      id: "chat-456",
      usage: { prompt_tokens: 8, completion_tokens: 2, cost: 0.02 },
    }),
    0,
    0,
  );
  expect(t.fields()).toMatchObject({
    tokensIn: 18,
    tokensOut: 7,
    cost: 0.05,
    calls: 2,
    requestIds: ["resp-123", "chat-456"],
  });
  expect(
    usageFromEvent({ id: "secret with spaces", usage: { input_tokens: 1, output_tokens: 1 } })
      ?.requestId,
  ).toBeUndefined();
});
const budget: CostReport["budget"] = {
  limit_usd: 100,
  settled_usd: 60,
  pending_usd: 25,
  committed_usd: 85,
  unknown_requests: 1,
  thresholds: [70, 85, 95],
  daily_requests: 0,
  monthly_requests: 0,
  daily_limit: 100,
  monthly_limit: 1000,
};
test("remaining budget uses settled plus live hold once", () => {
  expect(remainingBudget(budget)).toBe(15);
  expect(remainingBudget({ ...budget, limit_usd: 0 })).toBeNull();
});
test("70 percent warning threshold", () => {
  expect(spendWarnings({ ...budget, committed_usd: 70 })).toEqual([70]);
});
test("85 percent warning threshold", () => {
  expect(spendWarnings(budget)).toEqual([70, 85]);
});
test("95 percent warning threshold", () => {
  expect(spendWarnings({ ...budget, committed_usd: 95 })).toEqual([70, 85, 95]);
});
test("threshold configuration rejects duplicates, invalid limits and browser cost values", () => {
  expect(thresholdsInput.safeParse({ thresholds: [70, 85, 95] }).success).toBe(true);
  for (const thresholds of [[70, 70], [0], [101], []])
    expect(thresholdsInput.safeParse({ thresholds }).success).toBe(false);
  expect(
    priceInput.safeParse({
      model: "m",
      input: 1,
      output: 2,
      effective: "2026-11-04T12:00:00Z",
      reason: "Updated provider list",
      cost: 0,
    }).success,
  ).toBe(false);
});
test("report bounds and valid user attribution", () => {
  const f = { from: "2026-11-01T00:00:00Z", to: "2026-11-05T00:00:00Z" };
  expect(costFilters.parse(f).limit).toBe(50);
  for (const extra of [
    { limit: 101 },
    { offset: 10001 },
    { userId: "invalid" },
    { provider: "bad" },
    { cost: 0 },
    { to: "2026-10-01T00:00:00Z" },
    { to: "2028-01-01T00:00:00Z" },
  ])
    expect(costFilters.safeParse({ ...f, ...extra }).success).toBe(false);
});
test("CSV keeps unknown cost distinct from zero and neutralizes formulas", () => {
  const r = {
    groups: [
      {
        dimension: "model",
        label: "=EVIL()",
        requests: 1,
        input_tokens: 2,
        output_tokens: 3,
        actual_usd: null,
        estimated_usd: 0,
        legacy_usd: null,
        unknown_requests: 1,
      },
    ],
    trend: [],
  } as unknown as CostReport;
  const csv = costCsv(r);
  expect(csv).toContain("Unknown");
  expect(csv).toContain("'=EVIL()");
  expect(csv).toContain(",Unknown,0,Unknown,1");
});
