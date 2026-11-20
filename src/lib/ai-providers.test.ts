import { expect, test } from "bun:test";
import { providerFromUrl } from "./ai-providers";

test("provider attribution uses exact HTTPS host without credentials or ports", () => {
  expect(providerFromUrl("https://api.groq.com/openai/v1")).toBe("groq");
  expect(providerFromUrl("https://openrouter.ai/api/v1")).toBe("openrouter");
  expect(providerFromUrl("https://api.openai.com/v1")).toBe("openai");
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
