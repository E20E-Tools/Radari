import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { AI_BLOCK } from "./limits";
import { applySseLine, assistantMaxTokens, type StreamResult } from "./assistant-stream";

const sql = readFileSync("src/lib/__fixtures__/ai_security_record.sql", "utf8");

describe("AI block limits match the database", () => {
  test("off-topic: 5 within 10 minutes", () => {
    expect(AI_BLOCK.scopeViolations).toBe(5);
    expect(sql).toContain(
      `interval '${AI_BLOCK.scopeWindowMinutes} minutes';\n  _threshold := ${AI_BLOCK.scopeViolations};`,
    );
  });
  test("rate hits: 10 within 1 minute", () => {
    expect(AI_BLOCK.rateViolations).toBe(10);
    expect(sql).toContain(
      `interval '${AI_BLOCK.rateWindowMinutes} minute';\n  _threshold := ${AI_BLOCK.rateViolations};`,
    );
  });
  test("block lasts 15 minutes", () => {
    expect(AI_BLOCK.blockMinutes).toBe(15);
    expect(sql).toContain(`interval '${AI_BLOCK.blockMinutes} minutes',_code)`);
    expect(sql).toContain(`'retry_after',${AI_BLOCK.blockMinutes * 60}`);
  });
});

describe("assistant stream helpers keep behaviour", () => {
  test("token caps per speed", () => {
    expect(assistantMaxTokens("fast", "x", 9999)).toBe(300);
    expect(assistantMaxTokens("fast", "openai/gpt-oss-120b", 9999)).toBe(900);
    expect(assistantMaxTokens("detailed", "x", 1000)).toBe(1000);
  });
  test("parses deltas, finish reason and usage", () => {
    const r: StreamResult = { out: "", finish: "", usage: null, failure: "" };
    applySseLine('data: {"choices":[{"delta":{"content":"Hi"}}]}', r);
    applySseLine('data: {"choices":[{"finish_reason":"stop"}],"usage":{"prompt_tokens":3}}', r);
    applySseLine("data: [DONE]", r);
    expect(r).toEqual({ out: "Hi", finish: "stop", usage: { prompt_tokens: 3 }, failure: "" });
  });
});
