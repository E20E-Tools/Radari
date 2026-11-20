import { budgetMessage } from "@/lib/ai-budget";
import { AI_LIMITS } from "@/lib/limits";
import { sseData, StreamLimitError } from "@/lib/http-guard";

export type StreamUsage = Record<string, unknown>;
export interface StreamResult {
  out: string;
  finish: string;
  usage: StreamUsage | null;
  failure: string;
}

/** Applies one SSE `data:` line to the running result. */
export function applySseLine(line: string, r: StreamResult): void {
  if (!line.startsWith("data:")) return;
  const payload = line.slice(5).trim();
  if (!payload || payload === "[DONE]") return;
  try {
    const ev = JSON.parse(payload);
    const d = ev.choices?.[0]?.delta?.content;
    if (typeof d === "string") r.out += d;
    const fr = ev.choices?.[0]?.finish_reason;
    if (typeof fr === "string") r.finish = fr;
    if (ev.usage && typeof ev.usage === "object") r.usage = ev.usage;
    if (ev.error) r.failure = "stream_error";
  } catch {
    /* ignore partial */
  }
}

/**
 * Reads an OpenAI-style streaming body under hard byte/event limits; stops (cancelling the
 * reader) when the output grows past the safety cap or `signal` aborts.
 */
export async function readSseStream(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
  onProgress?: (result: StreamResult) => void,
): Promise<StreamResult> {
  const r: StreamResult = { out: "", finish: "", usage: null, failure: "" };
  try {
    for await (const p of sseData(body, { signal })) {
      signal?.throwIfAborted();
      applySseLine(`data: ${p}`, r);
      if (r.out.length > AI_LIMITS.maxStreamChars) {
        r.failure = "output_too_long";
        break;
      }
      onProgress?.(r);
    }
  } catch (e) {
    if (!(e instanceof StreamLimitError)) throw e;
    r.failure = e.code;
  }
  return r;
}

/** Output token cap per speed; reasoning headroom is taken from inside the gate limit, never above it. */
export function assistantMaxTokens(speed: string, model: string, gateMax: number): number {
  const cap =
    speed === "fast"
      ? AI_LIMITS.fastTokens
      : speed === "detailed"
        ? AI_LIMITS.detailedTokens
        : AI_LIMITS.balancedTokens;
  const limit = Math.max(1, Math.floor(gateMax));
  return Math.max(
    1,
    Math.min(cap + (model.includes("gpt-oss") ? AI_LIMITS.reasoningHeadroom : 0), limit),
  );
}

export function providerStatusMessage(status: number): string {
  if (status === 429) return "The AI provider is busy, please try again shortly.";
  if (status === 401) return "The AI provider rejected the API key.";
  return budgetMessage("provider_error");
}

export function endpointRefusedMessage(code: string): string {
  if (code === "dns_failed")
    return "Could not verify the AI provider address right now, please try again shortly.";
  return "The AI provider URL is not approved. Check the settings.";
}
