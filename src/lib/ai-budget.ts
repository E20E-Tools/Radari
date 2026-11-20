import { log } from "@/lib/logger";
import { typedRpc, type RpcCapable } from "@/lib/typed-rpc";
/** Server-side AI budget gate shared by the assistant and classification. Usage is counted only in the database. */

import { CancelledError, deadline, raceAbort } from "@/lib/http-guard";
import type { AiProvider } from "@/lib/ai-cost";

export type BudgetCode =
  | "account_required"
  | "off_topic"
  | "unsafe_request"
  | "temporarily_blocked"
  | "bad_request"
  | "duplicate"
  | "too_long"
  | "provider_unavailable"
  | "busy"
  | "rate_limited"
  | "user_daily_quota"
  | "user_monthly_quota"
  | "org_daily_quota"
  | "org_monthly_quota"
  | "org_spend_limit"
  | "model_unpriced"
  | "timeout"
  | "provider_error";

export interface Begin {
  ok: true;
  id: string;
  max_output_tokens: number;
  timeout_ms: number;
  log_prompts: boolean;
  remaining_today: number;
  /** Worst-case USD reserved atomically against the monthly dollar limit (0 when the model is unpriced). */
  hold_usd?: number;
  /** Model the reservation was priced for. */
  model?: string | null;
  /** False when the model has no price row (allowed only without a dollar limit; cost stays unrecorded, never 0). */
  priced?: boolean;
}
export interface Blocked {
  ok: false;
  code: BudgetCode;
  retry_after: number;
  /** Set for model_unpriced: the model that has no price. */
  model?: string;
}

/**
 * Hard upper bound for provider output tokens: the database gate limit always wins.
 * Callers may ask for less, never more; result is a positive integer.
 */
export function capOutputTokens(
  gate: Pick<Begin, "max_output_tokens">,
  requested?: number,
): number {
  const limit = Math.max(1, Math.floor(Number(gate.max_output_tokens) || 0));
  const want =
    requested === undefined || !Number.isFinite(requested) ? limit : Math.floor(requested);
  return Math.max(1, Math.min(want, limit));
}

const wait = (s: number) => {
  if (s <= 0) return "";
  if (s < 90) return ` Try again in ${s}s.`;
  const h = Math.ceil(s / 3600);
  return ` Resets in about ${h}h.`;
};

export function budgetMessage(code: BudgetCode, retryAfter = 0, model?: string): string {
  if (code === "model_unpriced") {
    const m = model ? `"${model.slice(0, 200)}"` : "this AI model";
    return `AI is unavailable: ${m} has no price set while a monthly spend limit is on. An admin must add its price in AI settings.`;
  }
  const m: Record<BudgetCode, [string, string]> = {
    account_required: [
      "AI requires an active signed-in account.",
      "AI requires an active signed-in account.",
    ],
    off_topic: [
      "This assistant only handles Technology Radar and site-related questions.",
      "This assistant only handles Technology Radar and site-related questions.",
    ],
    unsafe_request: [
      "This request violates the assistant's acceptable-use rules.",
      "This request violates the assistant's acceptable-use rules.",
    ],
    temporarily_blocked: [
      "AI access is temporarily blocked after repeated suspicious activity; this does not prove you are a robot.",
      "AI access is temporarily blocked after repeated suspicious activity; this does not prove you are a robot.",
    ],
    bad_request: ["Invalid request.", "Invalid request."],
    duplicate: ["This request was already sent.", "This request was already sent."],
    too_long: [
      "Your conversation is too long — start a new chat.",
      "Your conversation is too long — start a new chat.",
    ],
    provider_unavailable: [
      "The AI service is temporarily paused after repeated failures.",
      "The AI service is temporarily paused after repeated failures.",
    ],
    busy: [
      "Another answer is still running. Wait for it to finish.",
      "Another answer is still running. Wait for it to finish.",
    ],
    rate_limited: ["Too many questions in a minute.", "Too many questions in a minute."],
    user_daily_quota: ["You reached your daily AI limit.", "You reached your daily AI limit."],
    user_monthly_quota: [
      "You reached your monthly AI limit.",
      "You reached your monthly AI limit.",
    ],
    org_daily_quota: [
      "The organisation's daily AI limit was reached.",
      "The organisation's daily AI limit was reached.",
    ],
    org_monthly_quota: [
      "The organisation's monthly AI limit was reached.",
      "The organisation's monthly AI limit was reached.",
    ],
    model_unpriced: ["", ""],
    org_spend_limit: [
      "The monthly AI spending limit was reached.",
      "The monthly AI spending limit was reached.",
    ],
    timeout: ["The AI took too long to answer.", "The AI took too long to answer."],
    provider_error: ["The AI service failed.", "The AI service failed."],
  };
  return m[code][0] + wait(retryAfter);
}

/** Injected client; every call below is checked against the generated schema via typedRpc. */
type Rpc = RpcCapable;

const SAFE_DB_CODE = /^[A-Za-z0-9_.-]{1,40}$/;

/** Only a short safe code from a database error (e.g. SQLSTATE); never its free-text message. */
export function dbErrorCode(error: { code?: unknown } | null | undefined): string {
  const c = error?.code;
  return typeof c === "string" && SAFE_DB_CODE.test(c) ? c : "db_error";
}

/** Shown when the AI answered but its usage could not be settled: the result is withheld (fail closed). */
export const USAGE_UNRECORDED_MESSAGE =
  "The AI answer could not be recorded against your usage limits, so it was withheld. Please try again.";

export async function beginAi(
  db: Rpc,
  userId: string,
  kind: "assistant" | "classify",
  key: string,
  inputChars: number,
  scheduled = false,
  /** Model actually called when it differs from the configured provider model; prices the hold and settlement. */
  model?: string,
  provider?: AiProvider,
): Promise<Begin | Blocked> {
  const { data, error } = provider
    ? await typedRpc(db, "ai_begin_attributed", {
        _user: userId,
        _kind: kind,
        _key: key,
        _input_chars: inputChars,
        _model: model ?? null,
        _provider: provider,
        _scheduled: scheduled,
      })
    : // loose-rpc: ai_begin / ai_begin_scheduled are legacy overloads absent from the generated types.
      await db.rpc(
        scheduled ? "ai_begin_scheduled" : "ai_begin",
        scheduled
          ? { _key: key, _input_chars: inputChars, ...(model ? { _model: model } : {}) }
          : {
              _user: userId,
              _kind: kind,
              _key: key,
              _input_chars: inputChars,
              ...(model ? { _model: model } : {}),
            },
      );
  if (error || !data) {
    log.error("ai.begin_failed", { kind, scheduled, code: error ? dbErrorCode(error) : "no_data" });
    return { ok: false, code: "provider_unavailable", retry_after: 30 };
  }
  return data as Begin | Blocked;
}

/**
 * Raise the ONE reservation of a multi-call job so it covers every planned call (input + output cap each),
 * checked atomically against the monthly dollar limit. Never lowers the hold; finishAi settles it.
 */
export async function raiseHold(
  db: Rpc,
  id: string,
  inputChars: number,
  calls: number,
): Promise<{ ok: true; hold_usd: number } | Blocked> {
  const { data, error } = await typedRpc(db, "ai_hold_raise", {
    _id: id,
    _input_chars: Math.max(0, Math.floor(inputChars)),
    _calls: Math.max(1, Math.floor(calls)),
  });
  if (error || !data) {
    log.error("ai.hold_raise_failed", {
      usage_id: id,
      code: error ? dbErrorCode(error) : "no_data",
    });
    return { ok: false, code: "provider_unavailable", retry_after: 30 };
  }
  return data as { ok: true; hold_usd: number } | Blocked;
}

/**
 * Settle a reservation. Returns false when the settlement could not be written after one retry;
 * the failure is logged with safe codes only and an audited `ai.usage_unsettled` marker is written so
 * admins can see it (the held amount stays counted until the stale-hold sweep releases it).
 * Callers must not hand out a successful AI result when this returns false.
 */
export async function finishAi(
  db: Rpc,
  id: string,
  r: {
    status: "ok" | "error" | "timeout" | "cancelled";
    latencyMs: number;
    outputChars?: number;
    tokensIn?: number | null;
    tokensOut?: number | null;
    cost?: number | null;
    /** True when the counts are an estimate; missing counts are estimated by the database. */
    tokensEstimated?: boolean;
    requestIds?: string[];
    calls?: number;
    error?: string | undefined;
  },
): Promise<boolean> {
  const args = {
    _id: id,
    _status: r.status,
    _latency: r.latencyMs,
    _output_chars: r.outputChars ?? 0,
    _tokens_in: r.tokensIn ?? null,
    _tokens_out: r.tokensOut ?? null,
    _cost: r.cost ?? null,
    _error: r.error ?? null,
    _estimated: r.tokensEstimated === true,
    _request_ids: r.requestIds ?? [],
    _calls: r.calls ?? 1,
  };
  let code = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { error } = await typedRpc(db, "ai_finish_observed", args);
      if (!error) return true;
      code = dbErrorCode(error);
    } catch {
      code = "rpc_threw";
    }
  }
  log.error("ai.finish_failed", { usage_id: id, status: r.status, code });
  try {
    const { error } = await typedRpc(db, "audit_record", {
      _actor: null,
      _action: "ai.usage_unsettled",
      _target: `ai_usage:${id}`,
      _outcome: "failed",
      _details: `status=${r.status} code=${code}`,
    });
    if (error) log.error("ai.unsettled_marker_failed", { usage_id: id, code: dbErrorCode(error) });
  } catch {
    log.error("ai.unsettled_marker_failed", { usage_id: id, code: "rpc_threw" });
  }
  return false;
}

/**
 * One bounded retry for 429/502/503 before any output, honouring Retry-After up to 3s.
 * `timeoutMs` is a true end-to-end deadline: the signal handed to `run` (and so DNS-over-HTTPS,
 * connect, headers) plus the retry wait and the caller's body reads (pass `signal` to `sseData`)
 * all stop when it fires, even if `run` ignores the signal. `cancel()` clears the timer, aborts
 * the request and cancels the response body; callers must call it in a finally block.
 */
export async function fetchWithBudget(
  run: (signal: AbortSignal) => Promise<Response>,
  timeoutMs: number,
  sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
): Promise<{ res: Response; signal: AbortSignal; cancel: () => void }> {
  const d = deadline(timeoutMs);
  let res: Response | undefined;
  let cancelled = false;
  const cancel = () => {
    if (cancelled) return;
    cancelled = true;
    d.clear();
    if (!d.signal.aborted) d.abort();
    const body = res?.body;
    if (body && !body.locked) void body.cancel().catch(() => undefined);
  };
  try {
    res = await raceAbort(run(d.signal), d.signal);
    if ([429, 502, 503].includes(res.status)) {
      const ra = Math.min(3, Math.max(1, Number(res.headers.get("retry-after")) || 1));
      // Release the first response before waiting so its connection is not held.
      void res.body?.cancel().catch(() => undefined);
      await raceAbort(sleep(ra * 1000), d.signal);
      res = await raceAbort(run(d.signal), d.signal);
    }
  } catch (e) {
    cancel();
    throw e;
  }
  return { res, signal: d.signal, cancel };
}

export const isTimeout = (e: unknown, signal?: AbortSignal) =>
  (!!signal?.aborted && !(signal.reason instanceof CancelledError)) ||
  (e instanceof Error && /abort|timeout/i.test(e.name + e.message));
