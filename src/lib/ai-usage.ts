/**
 * Token usage read from either provider format, with a flagged estimate when usage is missing.
 * Standard (chat completions): usage.prompt_tokens / completion_tokens / total_tokens.
 * Alternative (Responses / Anthropic-style): usage.input_tokens / output_tokens / total_tokens.
 */
export type TokenUsage = {
  tokensIn: number;
  tokensOut: number;
  cost: number | null;
  requestId?: string;
};

const n = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;

/** Returns counts from a usage object in either format, or null when it reports nothing usable. */
export function readUsage(raw: unknown): TokenUsage | null {
  if (!raw || typeof raw !== "object") return null;
  const u = raw as Record<string, unknown>;
  let tin = n(u["prompt_tokens"]) ?? n(u["input_tokens"]);
  let tout = n(u["completion_tokens"]) ?? n(u["output_tokens"]);
  const total = n(u["total_tokens"]);
  if (tin === null && tout !== null && total !== null) tin = Math.max(0, total - tout);
  if (tout === null && tin !== null && total !== null) tout = Math.max(0, total - tin);
  if (tin === null || tout === null) return null;
  const cost =
    typeof u["cost"] === "number" && Number.isFinite(u["cost"]) && u["cost"] >= 0
      ? u["cost"]
      : null;
  return { tokensIn: tin, tokensOut: tout, cost };
}

/** Usage carried by one streamed event: chat chunks put it on `usage`, Responses on `response.usage`. */
export function usageFromEvent(ev: unknown): TokenUsage | null {
  if (!ev || typeof ev !== "object") return null;
  const e = ev as Record<string, unknown>;
  const resp = e["response"] as Record<string, unknown> | undefined;
  const usage = readUsage(e["usage"]) ?? readUsage(resp?.["usage"]);
  const id = resp?.["id"] ?? e["id"];
  return usage && typeof id === "string" && /^[A-Za-z0-9_.:-]{1,200}$/.test(id)
    ? { ...usage, requestId: id }
    : usage;
}

/** Conservative chars→tokens estimate (≈4 chars per token, rounded up). */
export const estimateTokens = (chars: number) => Math.ceil(Math.max(0, chars) / 4);

/** Sums usage over one or more calls; any call without reported usage is estimated and flags the total. */
export class UsageTally {
  tokensIn = 0;
  tokensOut = 0;
  cost: number | null = 0;
  estimated = false;
  calls = 0;
  requestIds: string[] = [];
  add(usage: TokenUsage | null, inputChars: number, outputChars: number) {
    this.calls++;
    if (usage) {
      if (usage.requestId && this.requestIds.length < 1000) this.requestIds.push(usage.requestId);
      this.tokensIn += usage.tokensIn;
      this.tokensOut += usage.tokensOut;
      this.cost = this.cost !== null && usage.cost !== null ? this.cost + usage.cost : null;
    } else {
      this.tokensIn += estimateTokens(inputChars);
      this.tokensOut += estimateTokens(outputChars);
      this.estimated = true;
      this.cost = null;
    }
  }
  /** Fields for finishAi; empty when no call was made (the database then estimates). */
  fields(): {
    tokensIn?: number;
    tokensOut?: number;
    cost?: number | null;
    tokensEstimated?: boolean;
    requestIds?: string[];
    calls?: number;
  } {
    if (this.calls === 0) return {};
    return {
      tokensIn: this.tokensIn,
      tokensOut: this.tokensOut,
      cost: this.cost,
      tokensEstimated: this.estimated,
      requestIds: this.requestIds,
      calls: this.calls,
    };
  }
}

/**
 * Known-zero usage for exits before any provider request was issued: without explicit zeros the
 * database estimates tokens from input_chars and could record spend for a call that never happened.
 */
export const NO_PROVIDER_USAGE = {
  outputChars: 0,
  tokensIn: 0,
  tokensOut: 0,
  cost: 0,
  tokensEstimated: false,
  calls: 0,
} as const;

/** finishAi fields for a single call. */
export function usageFields(usage: TokenUsage | null, inputChars: number, outputChars: number) {
  const t = new UsageTally();
  t.add(usage, inputChars, outputChars);
  return t.fields();
}
