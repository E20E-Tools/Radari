import { EndpointRefused, safeProviderFetch } from "@/lib/ai-endpoint";
import { readCappedText, sseData, StreamLimitError } from "@/lib/http-guard";
import { providerEnv, providerRequestFields, resolveProviderKey } from "@/lib/ai-provider-key";
import {
  beginAi,
  budgetMessage,
  capOutputTokens,
  fetchWithBudget,
  finishAi,
  USAGE_UNRECORDED_MESSAGE,
  raiseHold,
  isTimeout,
} from "@/lib/ai-budget";
import { AI_SCOPE_INSTRUCTIONS } from "@/lib/ai-protection";
import { httpErrorLogCode, streamErrorLogCode } from "@/lib/ai-provider-error";
import { NO_PROVIDER_USAGE, UsageTally, usageFromEvent, type TokenUsage } from "@/lib/ai-usage";
import { providerFromUrl } from "@/lib/ai-cost";

type Admin = Parameters<typeof beginAi>[0];
export type Fail = { ok: false; error: string; code: string };
type Prompt = { system: string; user: string };

/**
 * Several sequential provider calls under ONE budget reservation (one ai_begin / ai_finish pair,
 * so one ai_usage row counts against quotas). `plan` receives the gate's output-token limit
 * and returns the prompts; each call requests at most that limit. Any failed, empty or
 * (with failOnTruncation) truncated call fails the whole batch: no partial result is returned.
 */
export async function runProviderBatch(o: {
  supabaseAdmin: unknown;
  userId: string;
  requestKey: string;
  /** Size reported to the gate; use the unchunked prompt length. */
  inputChars: number;
  plan: (maxOutputTokens: number) => Prompt[];
  maxTokens?: number;
  effort?: "low" | "medium";
  scheduled?: boolean;
  failOnTruncation?: boolean;
  /** Usage kind recorded for quotas; defaults to assistant. */
  kind?: "assistant" | "classify";
  /** Test seam; defaults to the allowlisted provider fetch. */
  fetcher?: typeof safeProviderFetch;
}): Promise<{ ok: true; texts: string[]; model: string; host: string; calls: number } | Fail> {
  const admin = o.supabaseAdmin as {
    from: (t: string) => {
      select: (c: string) => {
        eq: (
          k: string,
          v: number,
        ) => { maybeSingle: () => Promise<{ data: Record<string, string> | null }> };
      };
    };
  };
  const { data: prov } = await admin
    .from("ai_provider_settings")
    .select("*")
    .eq("id", 1)
    .maybeSingle();
  const baseUrl = prov?.["base_url"] ?? "";
  const apiKey = resolveProviderKey(baseUrl, providerEnv());
  const model = prov?.["model"] ?? "";
  if (!apiKey || !baseUrl || !model)
    return {
      ok: false,
      code: "not_configured",
      error: "The AI model is not configured yet.",
    };
  const gate = await beginAi(
    o.supabaseAdmin as Admin,
    o.userId,
    o.kind ?? "assistant",
    o.requestKey,
    o.inputChars,
    o.scheduled === true,
    model,
    providerFromUrl(baseUrl),
  );
  if (!gate.ok)
    return {
      ok: false,
      code: gate.code,
      error: budgetMessage(gate.code, gate.retry_after, gate.model),
    };
  const started = Date.now();
  let prompts: Prompt[] = [];
  const texts: string[] = [];
  let totalChars = 0;
  // Usage per call, summed; calls whose provider reported nothing are estimated and flagged.
  const tally = new UsageTally();
  /** Set right before the first provider request is issued; earlier exits incurred no usage. */
  let attempted = false;
  // Cache the logical settlement, including a failed recording: never settle twice.
  let settlement: Promise<boolean> | undefined;
  const settle = (result: Parameters<typeof finishAi>[2]) => {
    settlement ??= finishAi(o.supabaseAdmin as Admin, gate.id, result);
    return settlement;
  };
  const fail = async (status: "error" | "timeout", code: string, error: string): Promise<Fail> => {
    const recorded = await settle({
      status,
      latencyMs: Date.now() - started,
      // Unknown usage stays estimated once a request was issued; before that it is known zero.
      ...(attempted ? { outputChars: totalChars, ...tally.fields() } : NO_PROVIDER_USAGE),
      error: prompts.length > 1 ? `${code} chunk=${texts.length + 1}/${prompts.length}` : code,
    });
    if (!recorded) return { ok: false, code: "usage_unrecorded", error: USAGE_UNRECORDED_MESSAGE };
    return { ok: false as const, code, error };
  };
  try {
    const maxTokens = capOutputTokens(gate, o.maxTokens);
    prompts = o.plan(maxTokens);
    if (prompts.length === 0) return await fail("error", "empty", budgetMessage("provider_error"));
    // One shared reservation: raise it to the worst case of every planned call before any provider call.
    if (prompts.length > 0) {
      const planned = prompts.reduce(
        (n, p) => n + AI_SCOPE_INSTRUCTIONS.length + 1 + p.system.length + p.user.length,
        0,
      );
      const held = await raiseHold(o.supabaseAdmin as Admin, gate.id, planned, prompts.length);
      if (!held.ok) {
        const recorded = await settle({
          status: "cancelled",
          latencyMs: Date.now() - started,
          ...NO_PROVIDER_USAGE,
          error: `hold_refused:${held.code}`,
        });
        if (!recorded)
          return { ok: false, code: "usage_unrecorded", error: USAGE_UNRECORDED_MESSAGE };
        return {
          ok: false,
          code: held.code,
          error: budgetMessage(held.code, held.retry_after, held.model),
        };
      }
    }
    for (const p of prompts) {
      let out = "";
      let finish = "";
      let streamError = "";
      let capped = false;
      let usage: TokenUsage | null = null;
      let pendingAttempt = false;
      const callInputChars = AI_SCOPE_INSTRUCTIONS.length + 1 + p.system.length + p.user.length;
      const recordAttempt = () => {
        if (!pendingAttempt) return;
        pendingAttempt = false;
        totalChars += out.length;
        tally.add(usage, callInputChars, out.length);
      };
      let signal: AbortSignal | undefined;
      try {
        const body = JSON.stringify({
          model,
          stream: true,
          stream_options: { include_usage: true },
          ...providerRequestFields(
            baseUrl,
            model,
            maxTokens,
            o.effort === "low" ? "low" : "medium",
          ),
          messages: [
            { role: "system", content: `${AI_SCOPE_INSTRUCTIONS}\n${p.system}` },
            { role: "user", content: p.user },
          ],
        });
        const r = await fetchWithBudget((sig) => {
          // fetchWithBudget may retry a rejected response. Each issued request is
          // accounted once, including retries and failures before response headers.
          recordAttempt();
          attempted = true;
          pendingAttempt = true;
          out = "";
          usage = null;
          return (o.fetcher ?? safeProviderFetch)(baseUrl, "/chat/completions", {
            method: "POST",
            signal: sig,
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
            body,
          });
        }, gate.timeout_ms);
        signal = r.signal;
        try {
          if (!r.res.ok || !r.res.body) {
            let body = "";
            try {
              body = ((await readCappedText(r.res, 8000, r.signal)) ?? "").slice(0, 2000);
            } catch {
              /* ignore */
            }
            recordAttempt();
            return await fail(
              "error",
              httpErrorLogCode(r.res.status, body),
              budgetMessage("provider_error"),
            );
          }
          for await (const d0 of sseData(r.res.body, { signal: r.signal })) {
            let ev: {
              choices?: { delta?: { content?: unknown }; finish_reason?: unknown }[];
              error?: unknown;
            };
            try {
              ev = JSON.parse(d0);
            } catch {
              continue;
            }
            if (!ev || typeof ev !== "object") continue;
            const d = ev.choices?.[0]?.delta?.content;
            if (typeof d === "string") out += d;
            const fr = ev.choices?.[0]?.finish_reason;
            if (typeof fr === "string") finish = fr;
            if (ev.error) streamError = streamErrorLogCode(ev.error);
            usage = usageFromEvent(ev as Record<string, unknown>) ?? usage;
            if (out.length > 30000) {
              capped = true;
              break; // leaving the loop cancels the reader immediately
            }
          }
        } finally {
          r.cancel();
        }
      } catch (e) {
        recordAttempt();
        if (e instanceof EndpointRefused)
          return await fail(
            "error",
            `endpoint_refused:${e.code}${e.detail ? ` ${e.detail}` : ""}`.slice(0, 400),
            e.code === "dns_failed"
              ? "Could not verify the AI provider address right now, please try again shortly."
              : "The AI provider URL is not approved. Check the settings.",
          );
        if (e instanceof StreamLimitError)
          return await fail("error", e.code, budgetMessage("provider_error"));
        if (isTimeout(e, signal)) return await fail("timeout", "timeout", budgetMessage("timeout"));
        return await fail("error", "network", "Could not reach the AI provider.");
      }
      recordAttempt();
      if (!out.trim())
        return await fail(
          "error",
          `empty${finish ? ` finish=${finish}` : ""}${streamError ? ` ${streamError}` : ""}`,
          budgetMessage("provider_error"),
        );
      if (o.failOnTruncation && (finish === "length" || capped))
        return await fail("error", "truncated", budgetMessage("provider_error"));
      texts.push(out);
    }
    const settled = await settle({
      status: "ok",
      latencyMs: Date.now() - started,
      outputChars: totalChars,
      ...tally.fields(),
    });
    if (!settled) return { ok: false, code: "usage_unrecorded", error: USAGE_UNRECORDED_MESSAGE };
    let host = "unknown";
    try {
      host = new URL(baseUrl).host;
    } catch {
      /* keep unknown */
    }
    return { ok: true, texts, model, host, calls: tally.calls };
  } catch {
    return await fail("error", "batch_error", budgetMessage("provider_error"));
  }
}
