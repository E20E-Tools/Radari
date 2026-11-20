import { describe, expect, it } from "vitest";

import { featureLabel, parseDailyLimit, parseUsageSummary } from "./ai-limits";

describe("parseUsageSummary", () => {
  it("maps the database summary to the admin view", () => {
    const s = parseUsageSummary({
      daily_requests: 30,
      today: { requests: 3, errors: 1, tokens_in: 2490, tokens_out: 46 },
      month: { requests: 9, errors: 4, tokens_in: 9000, tokens_out: 3000 },
      recent: [
        {
          started_at: "2026-11-20T14:53:21Z",
          who: "admin@e20e.tools",
          kind: "assistant",
          model: "gpt-6.2-sol",
          status: "ok",
          tokens_in: 2490,
          tokens_out: 46,
        },
      ],
    });
    expect(s.dailyRequests).toBe(30);
    expect(s.today).toEqual({ requests: 3, errors: 1, tokensIn: 2490, tokensOut: 46 });
    expect(s.recent[0]).toEqual({
      at: "2026-11-20T14:53:21Z",
      who: "admin@e20e.tools",
      feature: "Assistant & AI tools",
      model: "gpt-6.2-sol",
      status: "ok",
      tokensIn: 2490,
      tokensOut: 46,
    });
  });

  it("never shows money and tolerates missing or bad fields", () => {
    const s = parseUsageSummary({ today: { requests: "x", cost_usd: 5 }, recent: [null] });
    expect(s.dailyRequests).toBe(0);
    expect(s.today).toEqual({ requests: 0, errors: 0, tokensIn: 0, tokensOut: 0 });
    expect(Object.keys(s.recent[0]!)).not.toContain("cost");
    expect(s.recent[0]!.who).toBe("Unknown");
    expect(parseUsageSummary(null).recent).toEqual([]);
  });
});

describe("parseDailyLimit", () => {
  it("accepts whole numbers from 0 to the maximum", () => {
    expect(parseDailyLimit(" 30 ")).toEqual({ ok: true, value: 30 });
    expect(parseDailyLimit("0")).toEqual({ ok: true, value: 0 });
    expect(parseDailyLimit("100000")).toEqual({ ok: true, value: 100000 });
  });

  it("rejects anything else", () => {
    for (const bad of ["", "-1", "2.5", "abc", "1e3"]) expect(parseDailyLimit(bad).ok).toBe(false);
    expect(parseDailyLimit("100001").ok).toBe(false);
  });
});

it("labels usage kinds in plain English", () => {
  expect(featureLabel("classify")).toBe("Classification");
  expect(featureLabel("assistant")).toBe("Assistant & AI tools");
});
