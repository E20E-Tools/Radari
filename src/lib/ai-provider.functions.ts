import { requireAuthRate } from "./auth-rate.server";
import { assertActiveAdmin } from "./admin-guard";
import { featureGuard } from "./features.functions";
import { createServerFn } from "@tanstack/react-start";
import {
  aiProviderInput,
  pickOpenAiChatModels,
  providerEnv,
  providerSecretName,
  resolveProviderKey,
  OPENAI_BASE_URL,
} from "@/lib/ai-provider-key";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { checkProviderUrl } from "@/lib/ai-endpoint";

async function assertAdmin(context: { supabase: SupabaseClient; userId: string }) {
  await assertActiveAdmin(context, "ai_provider");
}

export interface AiProviderView {
  baseUrl: string;
  model: string;
  hasKey: boolean;
  /** Name of the project secret the selected provider needs (never its value). */
  secretName: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
  urlValid: boolean;
  speed: "fast" | "balanced" | "detailed";
}

/** Admin reads the provider config; keys live only in project secrets (names reported). */
export const getAiProvider = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("ai")])
  .handler(async ({ context }): Promise<AiProviderView> => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("ai_provider_settings")
      .select("base_url, model, speed, updated_at, updated_by")
      .eq("id", 1)
      .maybeSingle();
    const baseUrl = data?.base_url ?? "";
    const hasKey = !!resolveProviderKey(baseUrl, providerEnv());
    let updatedBy: string | null = null;
    if (data?.updated_by) {
      const { data: u } = await supabaseAdmin.auth.admin.getUserById(data.updated_by);
      updatedBy = u?.user?.email ?? null;
    }
    return {
      baseUrl,
      model: data?.model ?? "",
      hasKey,
      secretName: providerSecretName(baseUrl),
      updatedAt: data?.updated_at ?? null,
      updatedBy,
      urlValid: checkProviderUrl(baseUrl).ok,
      speed: (data?.speed as AiProviderView["speed"]) ?? "balanced",
    };
  });

/** Governance status: is the env secret for the selected provider present (name only, never the value)? */
export const aiKeyStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("ai_provider_settings")
      .select("base_url")
      .eq("id", 1)
      .maybeSingle();
    const baseUrl = data?.base_url ?? "";
    return {
      secretName: providerSecretName(baseUrl),
      configured: !!resolveProviderKey(baseUrl, providerEnv()),
    };
  });

/** Secret-free env status for every allowlisted provider (names + present flag only). */
export const aiProviderSecretStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("ai")])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    return {
      GROQ_API_KEY: Boolean(process.env["GROQ_API_KEY"]),
      OPENROUTER_API_KEY: Boolean(process.env["OPENROUTER_API_KEY"]),
      OPENAI_API_KEY: Boolean(process.env["OPENAI_API_KEY"]),
    };
  });

/** Admin-only: the newest chat models available to the saved OpenAI key (ids only). */
export const listOpenAiModels = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("ai")])
  .handler(
    async ({ context }): Promise<{ ok: true; models: string[] } | { ok: false; error: string }> => {
      await requireAuthRate(context.userId, "ai-provider:listOpenAiModels");
      await assertAdmin(context);
      const key = resolveProviderKey(OPENAI_BASE_URL, providerEnv());
      if (!key) return { ok: false, error: "OPENAI_API_KEY is missing from the project secrets." };
      const { listProviderModels } = await import("@/lib/ai-endpoint");
      try {
        const r = await listProviderModels(OPENAI_BASE_URL, key);
        if (!r.ok)
          return {
            ok: false,
            error:
              r.status === 401
                ? "OpenAI refused the key. Check OPENAI_API_KEY."
                : `OpenAI could not list models (status ${r.status}).`,
          };
        return { ok: true, models: pickOpenAiChatModels(r.data) };
      } catch {
        return { ok: false, error: "Could not reach OpenAI. Try again shortly." };
      }
    },
  );

export const saveAiProvider = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai")])
  .inputValidator((d: unknown) => aiProviderInput.parse(d))
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "ai-provider:saveAiProvider");
    await assertAdmin(context);
    const url = checkProviderUrl(data.baseUrl);
    if (!url.ok)
      return {
        ok: false as const,
        error: `Provider URL refused (${url.error}). Only approved HTTPS providers are allowed.`,
      };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const patch = {
      id: 1,
      base_url: url.baseUrl,
      model: data.model,
      speed: data.speed,
      updated_at: new Date().toISOString(),
      updated_by: context.userId,
    };
    const { error } = await supabaseAdmin.from("ai_provider_settings").upsert(patch as never);
    if (error) return { ok: false as const, error: "Could not save provider settings." };
    await supabaseAdmin.from("admin_activity").insert({
      user_id: context.userId,
      action: "ai_provider_change",
      target: url.host,
      details: `model=${data.model}; speed=${data.speed}`,
    });
    return { ok: true as const };
  });
