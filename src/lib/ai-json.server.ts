import { validateJson } from "@/lib/http-guard";
import { runProviderText } from "@/lib/ai-run.server";
import { log } from "@/lib/logger";
import type { AiAttempt } from "@/lib/ai-attempts";

/** Hard cap on accepted JSON output; a schema answer never needs more. */
const MAX_JSON_OUTPUT_CHARS = 60_000;

type Admin = unknown;

/** Pulls the first JSON object out of a model reply (tolerates code fences or stray prose). */
export function extractJson(text: string): unknown {
  const t = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/, "");
  try {
    return JSON.parse(t);
  } catch {
    const a = t.indexOf("{");
    const b = t.lastIndexOf("}");
    if (a < 0 || b <= a) throw new Error("bad_json");
    return JSON.parse(t.slice(a, b + 1));
  }
}

/**
 * One budgeted call to the admin-configured provider (e.g. Groq) that returns schema-checked JSON.
 * Budget hold/settlement, scope rules and usage logging come from `runProviderText`.
 */
export async function runJsonAi<T>(opts: {
  admin: Admin;
  userId: string;
  requestId: string;
  instructions: string;
  input: string;
  schemaName: string;
  schema: Record<string, unknown>;
}): Promise<({ ok: true; value: T } | { ok: false; error: string }) & { attempts: AiAttempt[] }> {
  const call = (requestKey: string) =>
    runProviderText({
      supabaseAdmin: opts.admin,
      userId: opts.userId,
      requestKey,
      kind: "classify",
      effort: "low",
      system:
        opts.instructions +
        `\n\nSchema id: ${opts.schemaName}. Reply with ONLY the JSON object itself (no wrapper key, no markdown, no prose) matching this JSON Schema exactly:\n` +
        JSON.stringify(opts.schema),
      user: opts.input,
    });
  const attempts: AiAttempt[] = [];
  const record = (n: number, res: Awaited<ReturnType<typeof call>>) => {
    const outcome: AiAttempt["outcome"] = res.ok
      ? "ok"
      : res.code === "empty"
        ? "empty_reply"
        : "error";
    attempts.push({ attempt: n, outcome });
    log[outcome === "ok" ? "info" : "warn"]("ai.json_attempt", {
      schema: opts.schemaName,
      attempt: n,
      outcome,
      code: res.ok ? undefined : res.code,
    });
  };
  let r = await call(opts.requestId);
  record(1, r);
  // Free-tier reasoning models occasionally end with an empty reply; one separately budgeted retry.
  if (!r.ok && r.code === "empty") {
    r = await call(`${opts.requestId.slice(0, 74)}-retry`);
    record(2, r);
  }
  const done = <X extends object>(x: X) => ({ ...x, attempts });
  if (!r.ok) return done({ ok: false as const, error: r.error });
  if (!r.text.trim() || r.text.length > MAX_JSON_OUTPUT_CHARS)
    return done({ ok: false as const, error: "The AI returned no usable answer." });
  try {
    let parsed = extractJson(r.text);
    // Some models wrap the answer as { "<schema id>": {...} }; unwrap that one known shape.
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const keys = Object.keys(parsed);
      const inner = (parsed as Record<string, unknown>)[opts.schemaName];
      if (keys.length === 1 && inner && typeof inner === "object") parsed = inner;
    }
    // Never trust the model's promise: validate the shape before returning it.
    if (validateJson(parsed, opts.schema))
      return done({ ok: false as const, error: "The AI returned no usable answer." });
    return done({ ok: true as const, value: parsed as T });
  } catch {
    return done({ ok: false as const, error: "The AI returned no usable answer." });
  }
}
