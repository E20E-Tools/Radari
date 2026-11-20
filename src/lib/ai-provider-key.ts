import { z } from "zod";

/**
 * Provider keys come only from server environment secrets, matched to the
 * selected provider URL; a key is never sent to another provider.
 */
export const OPENAI_BASE_URL = "https://api.openai.com/v1";

/** Project secrets the provider screen may report (names only). */
export const PROVIDER_SECRET_NAMES = [
  "GROQ_API_KEY",
  "OPENROUTER_API_KEY",
  "OPENAI_API_KEY",
] as const;
export type ProviderSecretName = (typeof PROVIDER_SECRET_NAMES)[number];
export type ProviderEnv = Partial<Record<ProviderSecretName, string | undefined>>;

export function providerSecretName(baseUrl: string): ProviderSecretName | null {
  if (baseUrl === "https://api.groq.com/openai/v1") return "GROQ_API_KEY";
  if (baseUrl === "https://openrouter.ai/api/v1") return "OPENROUTER_API_KEY";
  if (baseUrl === OPENAI_BASE_URL) return "OPENAI_API_KEY";
  return null;
}

/** Returns only the key matching the selected provider, so a key never reaches another provider. */
export function resolveProviderKey(baseUrl: string, env: ProviderEnv): string {
  const name = providerSecretName(baseUrl);
  return name ? env[name] || "" : "";
}

/** Server-only: the provider secrets read from the environment inside a handler. */
export function providerEnv(): ProviderEnv {
  return {
    GROQ_API_KEY: process.env["GROQ_API_KEY"],
    OPENROUTER_API_KEY: process.env["OPENROUTER_API_KEY"],
    OPENAI_API_KEY: process.env["OPENAI_API_KEY"],
  };
}

/** OpenAI reasoning models (GPT-5 and later, o-series) accept reasoning_effort and reject max_tokens. */
export function isOpenAiReasoningModel(model: string): boolean {
  return /^(gpt-([5-9]|\d{2})|o\d)/.test(model);
}

/**
 * Request fields that differ by provider: OpenAI's current models need max_completion_tokens,
 * and its reasoning models take reasoning_effort; other providers keep max_tokens.
 */
export function providerRequestFields(
  baseUrl: string,
  model: string,
  maxTokens: number,
  effort: "low" | "medium",
): Record<string, unknown> {
  if (baseUrl === OPENAI_BASE_URL)
    return {
      max_completion_tokens: maxTokens,
      ...(isOpenAiReasoningModel(model) ? { reasoning_effort: effort } : {}),
    };
  return {
    max_tokens: maxTokens,
    ...(model.includes("gpt-oss") ? { reasoning_effort: effort } : {}),
  };
}

/** Chat models worth offering from OpenAI's model list, newest first. */
export function pickOpenAiChatModels(list: { id: string; created?: number }[]): string[] {
  return list
    .filter(
      (m) =>
        /^(gpt-|o\d|chatgpt-)/.test(m.id) &&
        !/(audio|realtime|transcribe|tts|image|search|embedding|instruct|codex|moderation)/.test(
          m.id,
        ),
    )
    .sort((a, b) => (b.created ?? 0) - (a.created ?? 0) || a.id.localeCompare(b.id))
    .map((m) => m.id);
}

/** Provider settings input: strict, so an API key or clear-key payload is refused. */
export const aiProviderInput = z
  .object({
    baseUrl: z.string().max(300),
    model: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .regex(/^[\w.:/@-]+$/),
    speed: z.enum(["fast", "balanced", "detailed"]),
  })
  .strict();
