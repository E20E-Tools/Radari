/**
 * Published list prices in US dollars per million tokens, checked by hand (no live price feed).
 * Used only to show an estimate next to a run; the provider's invoice is the real figure.
 */
export const AI_PRICES_CHECKED = "2026-11-23";
export const AI_PRICES: Record<string, { input: number; output: number }> = {
  "gpt-6.2-sol": { input: 2, output: 10 },
};

/** Estimated cost in dollars, or null for a model without a listed price. */
export function estimateCost(model: string | null, tokensIn: number, tokensOut: number) {
  const p = model ? AI_PRICES[model] : undefined;
  if (!p) return null;
  return (tokensIn * p.input + tokensOut * p.output) / 1_000_000;
}
