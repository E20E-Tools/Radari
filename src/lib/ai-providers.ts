/** The AI providers the app can call, identified from their API host. */
export const PROVIDERS = [
  "groq",
  "openrouter",
  "mistral",
  "deepseek",
  "together",
  "ai_gateway",
  "openai",
] as const;
export type AiProvider = (typeof PROVIDERS)[number];
export function providerFromUrl(url: string): AiProvider | undefined {
  const hosts: Record<string, AiProvider> = {
    "api.groq.com": "groq",
    "openrouter.ai": "openrouter",
    "api.mistral.ai": "mistral",
    "api.deepseek.com": "deepseek",
    "api.together.xyz": "together",
    "ai.gateway.lovable.dev": "ai_gateway",
    "api.openai.com": "openai",
  };
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.username && !u.password && !u.port
      ? hosts[u.hostname]
      : undefined;
  } catch {
    return undefined;
  }
}
