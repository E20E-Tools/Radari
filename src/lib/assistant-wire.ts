import { extractReferences, type AssistantItem, type Reference } from "./assistant-context";
import { sseData } from "./http-guard";

export type AssistantResult =
  | {
      ok: true;
      reply: string;
      refs: Reference[];
      evidence: boolean;
      logId: string | null;
      latencyMs: number;
      remainingToday: number;
    }
  | { ok: false; error: string; code?: string; retryAfter?: number };

/** Hide complete, malformed and split citation markers before any text crosses to the UI. */
export function safeStreamingText(raw: string, items: AssistantItem[]): string {
  const pending = raw.lastIndexOf("[");
  if (
    pending >= 0 &&
    !raw.slice(pending).includes("]") &&
    ("[ref:".startsWith(raw.slice(pending)) || raw.slice(pending).startsWith("[ref:"))
  )
    raw = raw.slice(0, pending);
  return extractReferences(raw, items)
    .text.replace(/\[ref:[^\]]*\]?/g, "")
    .trim();
}

/** Progress phases are the only events before the terminal result (strict settlement policy). */
export type AssistantPhase = "checking" | "generating" | "finalizing";
const PHASES = new Set<string>(["checking", "generating", "finalizing"]);

/**
 * Read the assistant SSE stream. Strict settlement: answer text arrives only in the terminal
 * `done` event, after usage was recorded. Any legacy `text`/`delta` event is ignored.
 */
export async function consumeAssistantStream(
  response: Response,
  signal: AbortSignal,
  onPhase: (phase: AssistantPhase) => void,
): Promise<AssistantResult> {
  if (
    !response.ok ||
    !response.body ||
    !response.headers.get("content-type")?.includes("text/event-stream")
  )
    throw new Error("stream_unavailable");
  for await (const payload of sseData(response.body, { signal })) {
    const event = JSON.parse(payload) as { type: string; phase?: string; result?: AssistantResult };
    if (event.type === "status" && typeof event.phase === "string" && PHASES.has(event.phase))
      onPhase(event.phase as AssistantPhase);
    if (event.type === "done" && event.result) return event.result;
  }
  throw new Error("stream_incomplete");
}

/**
 * A transport failure before the provider started may retry once over the complete RPC with the same
 * idempotency key. Explicit Stop never retries; once generation started the error is surfaced instead.
 * The fallback receives the same AbortSignal so Stop cancels it end to end.
 */
export async function streamWithFallback(
  stream: (onPhase: (phase: AssistantPhase) => void) => Promise<AssistantResult>,
  fallback: (signal: AbortSignal) => Promise<AssistantResult>,
  signal: AbortSignal,
  onPhase: (phase: AssistantPhase, via: "stream" | "fallback") => void,
): Promise<AssistantResult> {
  let started = false;
  try {
    return await stream((phase) => {
      if (phase !== "checking") started = true;
      onPhase(phase, "stream");
    });
  } catch (error) {
    if (started || signal.aborted) throw error;
    onPhase("checking", "fallback");
    return fallback(signal);
  }
}
