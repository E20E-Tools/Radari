import { describe, expect, test } from "bun:test";
import { capOutputTokens } from "./ai-budget";
import { assistantMaxTokens } from "./assistant-stream";

describe("hard output token cap", () => {
  test("request above the database limit is clamped (4000 limit, 6000 asked -> 4000)", () => {
    expect(capOutputTokens({ max_output_tokens: 4000 }, 6000)).toBe(4000);
  });
  test("a limit below 1200 is never raised to 1200", () => {
    expect(capOutputTokens({ max_output_tokens: 800 })).toBe(800);
    expect(capOutputTokens({ max_output_tokens: 800 }, 1200)).toBe(800);
  });
  test("smaller requests are honoured and result is at least 1", () => {
    expect(capOutputTokens({ max_output_tokens: 4000 }, 500)).toBe(500);
    expect(capOutputTokens({ max_output_tokens: 4000 }, 0)).toBe(1);
    expect(capOutputTokens({ max_output_tokens: 0 })).toBe(1);
  });
  test("assistant thinking headroom never exceeds the limit", () => {
    expect(assistantMaxTokens("fast", "openai/gpt-oss-120b", 500)).toBe(500);
    expect(assistantMaxTokens("detailed", "openai/gpt-oss-120b", 700)).toBeLessThanOrEqual(700);
  });
});
