import { expect, test } from "bun:test";
import {
  aiProviderInput,
  pickOpenAiChatModels,
  providerRequestFields,
  providerSecretName,
  resolveProviderKey,
} from "./ai-provider-key";

const GROQ = "https://api.groq.com/openai/v1";
const ROUTER = "https://openrouter.ai/api/v1";
const MISTRAL = "https://api.mistral.ai/v1";
const OPENAI = "https://api.openai.com/v1";
const ENV = {
  GROQ_API_KEY: "groq-test",
  OPENROUTER_API_KEY: "router-test",
  OPENAI_API_KEY: "openai-test",
};

test("Groq uses only its matching environment credential", () => {
  expect(resolveProviderKey(GROQ, ENV)).toBe("groq-test");
  expect(resolveProviderKey(GROQ, { ...ENV, GROQ_API_KEY: undefined })).toBe("");
});
test("OpenRouter uses only its matching environment credential", () => {
  expect(resolveProviderKey(ROUTER, ENV)).toBe("router-test");
  expect(resolveProviderKey(ROUTER, { ...ENV, OPENROUTER_API_KEY: undefined })).toBe("");
});
test("providers without an env secret receive no key", () => {
  expect(resolveProviderKey(MISTRAL, ENV)).toBe("");
  expect(resolveProviderKey("https://example.invalid", ENV)).toBe("");
});
test("each provider names the secret it needs", () => {
  expect(providerSecretName(GROQ)).toBe("GROQ_API_KEY");
  expect(providerSecretName(ROUTER)).toBe("OPENROUTER_API_KEY");
  expect(providerSecretName(MISTRAL)).toBeNull();
});
test("provider settings refuse an API key or clear-key payload", () => {
  const base = { baseUrl: GROQ, model: "llama-3", speed: "fast" };
  expect(aiProviderInput.safeParse(base).success).toBe(true);
  expect(aiProviderInput.safeParse({ ...base, apiKey: "sk-abcdefghijklmnop" }).success).toBe(false);
  expect(aiProviderInput.safeParse({ ...base, clearKey: true }).success).toBe(false);
});

test("OpenAI uses only OPENAI_API_KEY", () => {
  expect(providerSecretName(OPENAI)).toBe("OPENAI_API_KEY");
  expect(resolveProviderKey(OPENAI, ENV)).toBe("openai-test");
  expect(resolveProviderKey(OPENAI, { ...ENV, OPENAI_API_KEY: undefined })).toBe("");
  expect(resolveProviderKey(GROQ, { OPENAI_API_KEY: "openai-test" })).toBe("");
});
test("OpenAI requests use max_completion_tokens; reasoning models get an effort", () => {
  expect(providerRequestFields(OPENAI, "gpt-5", 900, "low")).toEqual({
    max_completion_tokens: 900,
    reasoning_effort: "low",
  });
  expect(providerRequestFields(OPENAI, "gpt-6.2-sol", 900, "low").reasoning_effort).toBe("low");
  expect(providerRequestFields(OPENAI, "gpt-4.1", 900, "low")).toEqual({
    max_completion_tokens: 900,
  });
  expect(providerRequestFields(GROQ, "llama-3.3", 900, "low")).toEqual({ max_tokens: 900 });
});
test("OpenAI model list keeps chat models, newest first", () => {
  expect(
    pickOpenAiChatModels([
      { id: "gpt-4o", created: 1 },
      { id: "gpt-5", created: 3 },
      { id: "text-embedding-3-large", created: 4 },
      { id: "gpt-4o-realtime-preview", created: 5 },
      { id: "o3", created: 2 },
    ]),
  ).toEqual(["gpt-5", "o3", "gpt-4o"]);
});
