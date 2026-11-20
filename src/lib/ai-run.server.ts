import { runProviderBatch, type Fail } from "@/lib/ai-batch.server";

export { runProviderBatch };

/** One budgeted, non-interactive call to the admin-configured provider; returns the full text reply. */
export async function runProviderText(o: {
  supabaseAdmin: unknown;
  userId: string;
  requestKey: string;
  system: string;
  user: string;
  /** Output-token cap for long batch drafts (defaults to the admin per-answer cap). */
  maxTokens?: number;
  effort?: "low" | "medium";
  scheduled?: boolean;
  kind?: "assistant" | "classify";
}): Promise<{ ok: true; text: string; model: string; host: string } | Fail> {
  const r = await runProviderBatch({
    ...o,
    inputChars: `${o.system}\n${o.user}`.length,
    plan: () => [{ system: o.system, user: o.user }],
    failOnTruncation: false,
  });
  return r.ok ? { ok: true, text: r.texts[0] ?? "", model: r.model, host: r.host } : r;
}
