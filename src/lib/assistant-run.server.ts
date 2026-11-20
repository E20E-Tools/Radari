import { NO_PROVIDER_USAGE, readUsage, UsageTally } from "@/lib/ai-usage";
export { NO_PROVIDER_USAGE };
import { providerFromUrl } from "@/lib/ai-cost";
import { readCappedText } from "@/lib/http-guard";
import { providerEnv, providerRequestFields, resolveProviderKey } from "@/lib/ai-provider-key";
import { type assistantRequestSchema } from "./assistant-request";
import { AI_LIMITS } from "@/lib/limits";
import {
  assistantMaxTokens,
  endpointRefusedMessage,
  providerStatusMessage,
  readSseStream,
  type StreamResult,
} from "@/lib/assistant-stream";
import { unparseableMessage } from "@/lib/ai-reply-format";
import { EndpointRefused, safeProviderFetch } from "@/lib/ai-endpoint";
import {
  beginAi,
  budgetMessage,
  capOutputTokens,
  fetchWithBudget,
  finishAi,
  raiseHold,
  USAGE_UNRECORDED_MESSAGE,
  isTimeout,
} from "@/lib/ai-budget";
import { httpErrorLogCode } from "@/lib/ai-provider-error";
import { extractReferences, retrieve, systemPrompt } from "@/lib/assistant-context";
import { assistantContext, factNames } from "@/lib/assistant-facts";
import { loadAssistantItems } from "@/lib/assistant-facts.server";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { z } from "zod";
import { safeStreamingText, type AssistantPhase, type AssistantResult } from "./assistant-wire";
import { TECHNOLOGY_ALIASES, fuzzyToken } from "./assistant-retrieval";
import { norm } from "./assistant-context";

export async function runAssistant(
  data: z.infer<typeof assistantRequestSchema>,
  context: { supabase: SupabaseClient<Database>; userId: string },
  options: {
    signal?: AbortSignal;
    /** Progress only — never answer text. Answer content is returned after finishAi succeeds. */
    onProgress?: (phase: AssistantPhase) => void;
  } = {},
): Promise<AssistantResult> {
  const started = Date.now();
  options.onProgress?.("checking");
  const { requireAiAccount, guardAiText } = await import("@/lib/ai-protection.server");
  const accountFailure = await requireAiAccount(context.supabase, context.userId);
  if (accountFailure) return accountFailure;
  const { requireAuthRate } = await import("./auth-rate.server");
  await requireAuthRate(context.userId, "assistant:askAssistant");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // Everything the assistant knows is read with the caller's own client (see assistant-facts.server).
  const today = new Date().toISOString().slice(0, 10);
  const loaded = await loadAssistantItems(context.supabase, today);
  if (!loaded) return { ok: false, error: budgetMessage("provider_unavailable") };
  const scopeItems = loaded;
  const names = [...scopeItems.map((i) => i.name), ...factNames(scopeItems)];
  // Recognize aliases/typos only for actual public item names; explicit unsafe/mixed requests
  // still go through the unchanged scope guard and every history turn is screened.
  const queryTokens = (data.messages.at(-1)?.content ?? "").split(/[^\p{L}\p{N}]+/u);
  for (const item of scopeItems) {
    for (const [canonical, aliases] of Object.entries(TECHNOLOGY_ALIASES))
      if (norm(item.name).replace(/\.js$/, "") === canonical) names.push(...aliases);
    for (const token of queryTokens)
      if (item.name.split(/[^\p{L}\p{N}]+/u).some((part) => fuzzyToken(norm(token), norm(part))))
        names.push(token);
  }
  if (data.messages.at(-1)?.role !== "user")
    return { ok: false, code: "bad_request", error: budgetMessage("bad_request") };
  const latest = data.messages.at(-1);
  if (!latest) return { ok: false, error: budgetMessage("bad_request") };
  const { hasRadarContext } = await import("@/lib/ai-protection");
  // Short follow-ups ("tell me more", "why?") stay in scope when the conversation
  // already established a radar topic; explicit off-topic/unsafe patterns still refuse.
  const priorContext = hasRadarContext(data.messages.slice(0, -1), names);
  const scopeFailure = await guardAiText(
    supabaseAdmin,
    context.userId,
    latest.content,
    names,
    priorContext,
  );
  if (scopeFailure) return scopeFailure;
  const { data: prov } = await supabaseAdmin
    .from("ai_provider_settings")
    .select("*")
    .eq("id", 1)
    .maybeSingle();
  const apiKey = resolveProviderKey(prov?.base_url ?? "", providerEnv());
  if (!apiKey || !prov?.base_url || !prov.model)
    return {
      ok: false,
      error: "The AI model is not configured yet.",
    };

  // Only the latest turns are sent; their size is checked by the budget gate before any outbound call.
  // Earlier assistant replies come from the caller and cannot be trusted as the model's own words,
  // so they are forwarded only as quoted, user-role context — never with the assistant role.
  // Every user turn is screened; failed history turns (and their replies) are dropped, capped by count and size.
  const { buildForwardTurns } = await import("@/lib/ai-protection");
  const recentTurns = buildForwardTurns(data.messages, names, AI_LIMITS.maxTurns);
  const inputChars = recentTurns.reduce((n, m) => n + m.content.length, 0);
  const gate = await beginAi(
    supabaseAdmin as never,
    context.userId,
    "assistant",
    data.requestId,
    inputChars,
    false,
    prov.model,
    providerFromUrl(prov.base_url),
  );
  if (!gate.ok)
    return {
      ok: false,
      code: gate.code,
      retryAfter: gate.retry_after,
      error: budgetMessage(gate.code, gate.retry_after, gate.model),
    };

  let settlementAttempted = false;
  /** Set immediately before the paid provider request is issued; earlier exits incurred no usage. */
  let providerStarted = false;
  let stream: StreamResult = { out: "", finish: "", usage: null, failure: "" };
  let inputForUsage = inputChars;
  const tally = new UsageTally();
  let pendingAttempt = false;
  const recordAttempt = () => {
    if (!pendingAttempt) return;
    pendingAttempt = false;
    tally.add(readUsage(stream.usage), inputForUsage, stream.out.length);
  };
  try {
    // Read only display context; public technology data above is reused for retrieval.
    const { data: cfg } = await context.supabase
      .from("radar_config")
      .select("key, value")
      .in("key", ["settings", "categories"]);
    const config = Object.fromEntries((cfg ?? []).map((r) => [r.key, r.value])) as Record<
      string,
      unknown
    >;
    const settings = (config["settings"] ?? {}) as { title?: string; titleAr?: string };
    const categories = (Array.isArray(config["categories"]) ? config["categories"] : []) as {
      id: string;
      name: string;
    }[];
    const items = scopeItems;
    const userText = recentTurns
      .filter((m) => m.role === "user")
      .slice(-3)
      .map((m) => m.content)
      .join("\n");
    const relevant = retrieve(userText, items, 8, categories);
    const blocks = assistantContext(items, relevant);
    const catLines = categories.map((c) => `- ${c.id}: ${c.name}`).join("\n");
    const instructions = systemPrompt({
      title: settings.title ?? "Technology Radar",
      lang: data.lang,
      speed: prov.speed,
      categories: catLines,
      context: blocks.details,
      catalog: blocks.catalog,
      today,
      hasEvidence: relevant.length > 0,
    });
    inputForUsage = instructions.length + inputChars;
    // The admission hold was priced on the user turns (keeps the per-turn size limit). Raise the same
    // reservation to the full bounded provider payload (instructions + retrieved context + turns)
    // before any paid call; a refusal releases the hold without contacting the provider.
    const held = await raiseHold(supabaseAdmin as never, gate.id, inputForUsage, 1);
    if (!held.ok) {
      settlementAttempted = true;
      await finishAi(supabaseAdmin as never, gate.id, {
        status: "cancelled",
        latencyMs: Date.now() - started,
        ...NO_PROVIDER_USAGE,
        error: `hold_refused:${held.code}`,
      });
      return {
        ok: false,
        code: held.code,
        retryAfter: held.retry_after,
        error: budgetMessage(held.code, held.retry_after, held.model),
      };
    }
    if (options.signal?.aborted) {
      settlementAttempted = true;
      await finishAi(supabaseAdmin as never, gate.id, {
        status: "cancelled",
        latencyMs: Date.now() - started,
        ...NO_PROVIDER_USAGE,
        error: "cancelled_before_provider",
      });
      return { ok: false, code: "cancelled", error: "Cancelled." };
    }
    const fail = async (status: "error" | "timeout", code: string, msg: string) => {
      recordAttempt();
      settlementAttempted = true;
      await finishAi(supabaseAdmin as never, gate.id, {
        status: options.signal?.aborted ? "cancelled" : status,
        outputChars: stream.out.length,
        ...tally.fields(),
        latencyMs: Date.now() - started,
        error: code,
      });
      return { ok: false as const, code, error: msg };
    };

    let signal: AbortSignal | undefined;
    let generating = false;
    try {
      const r = await fetchWithBudget((sig) => {
        recordAttempt();
        providerStarted = true;
        pendingAttempt = true;
        stream = { out: "", finish: "", usage: null, failure: "" };
        return safeProviderFetch(prov.base_url, "/chat/completions", {
          method: "POST",
          signal: options.signal ? AbortSignal.any([sig, options.signal]) : sig,
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model: prov.model,
            stream: true,
            stream_options: { include_usage: true },
            // Reasoning models burn output tokens while thinking; keep the effort low for fast modes.
            // Thinking tokens count against the output cap; without headroom a short cap ends before any answer.
            ...providerRequestFields(
              prov.base_url,
              prov.model,
              capOutputTokens(
                gate,
                assistantMaxTokens(prov.speed, prov.model, gate.max_output_tokens),
              ),
              prov.speed === "detailed" ? "medium" : "low",
            ),
            messages: [
              { role: "system", content: instructions },
              // Roles come from the validated schema, never from raw caller roles beyond it.
              ...recentTurns,
            ],
          }),
        });
      }, gate.timeout_ms);
      signal = r.signal;
      const res = r.res;
      try {
        if (!res.ok || !res.body) {
          const msg = providerStatusMessage(res.status);
          // Only the status and a safe provider error code reach the usage log, never response text.
          let body = "";
          try {
            body = ((await readCappedText(res, 8000, r.signal)) ?? "").slice(0, 2000);
          } catch {
            /* body already consumed or unavailable */
          }
          return await fail("error", httpErrorLogCode(res.status, body), msg);
        }
        stream = await readSseStream(
          res.body,
          options.signal ? AbortSignal.any([r.signal, options.signal]) : r.signal,
          (current) => {
            stream = current;
            if (!generating && current.out) {
              generating = true;
              options.onProgress?.("generating");
            }
          },
        );
      } finally {
        r.cancel();
      }
    } catch (e) {
      if (e instanceof EndpointRefused)
        return await fail(
          "error",
          `endpoint_refused:${e.code}${e.detail ? ` ${e.detail}` : ""}`.slice(0, 400),
          endpointRefusedMessage(e.code),
        );
      if (isTimeout(e, signal)) return await fail("timeout", "timeout", budgetMessage("timeout"));
      return await fail("error", "network", "Could not reach the AI provider.");
    }
    recordAttempt();
    const { out, finish, failure } = stream;
    const latencyMs = Date.now() - started;
    // Catalog lines are citable too, so references are checked against every visible item.
    const cited = extractReferences(out.trim(), items);
    const reply = safeStreamingText(out.trim(), items);
    const ok = !failure && !!reply;
    settlementAttempted = true;
    options.onProgress?.("finalizing");
    const settled = await finishAi(supabaseAdmin as never, gate.id, {
      status: ok ? "ok" : "error",
      latencyMs,
      outputChars: out.length,
      error: ok ? undefined : failure || `empty${finish ? ` finish=${finish}` : ""}`,
      ...tally.fields(),
    });
    // Prompts are not stored unless an admin explicitly enabled prompt logging.
    const question = gate.log_prompts ? (recentTurns.at(-1)?.content.slice(0, 500) ?? null) : null;
    const { data: log } = await supabaseAdmin
      .from("assistant_logs")
      .insert({ user_id: context.userId, model: prov.model, question, latency_ms: latencyMs, ok })
      .select("id")
      .maybeSingle();
    if (!ok)
      return {
        ok: false,
        error: failure
          ? budgetMessage("provider_error")
          : unparseableMessage(finish === "length" ? "truncated" : "empty"),
      };
    if (!settled) return { ok: false, error: USAGE_UNRECORDED_MESSAGE };
    // A reply that hit the length limit is kept, but the user is told it was shortened.
    const cutNote =
      finish === "length" ? "\n\n(Reply cut short by the length limit — ask me to continue.)" : "";
    return {
      ok: true,
      reply: reply + cutNote,
      refs: cited.refs,
      evidence: relevant.length > 0 || cited.refs.length > 0,
      logId: log?.id ?? null,
      latencyMs,
      remainingToday: gate.remaining_today,
    };
  } catch {
    recordAttempt();
    if (!settlementAttempted)
      await finishAi(supabaseAdmin as never, gate.id, {
        status: options.signal?.aborted ? "cancelled" : "error",
        latencyMs: Date.now() - started,
        error: providerStarted ? "assistant_internal" : "assistant_internal_before_provider",
        // Unknown usage stays estimated once the provider was contacted; before that it is known zero.
        ...(providerStarted
          ? {
              outputChars: stream.out.length,
              ...tally.fields(),
            }
          : NO_PROVIDER_USAGE),
      });
    return { ok: false, error: "Could not complete the assistant answer." };
  }
}
