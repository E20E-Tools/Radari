import { log } from "@/lib/logger";
import { budgetMessage, dbErrorCode, type Blocked } from "@/lib/ai-budget";
import { aiScopeConfidence, checkAiScope } from "@/lib/ai-protection";

type Db = {
  rpc: (
    name: "is_role_holder",
    args: { _user_id: string },
  ) => PromiseLike<{ data: unknown; error: unknown }>;
};
type SecurityDb = {
  rpc: (
    name: "ai_security_record",
    args: { _user: string; _code: string; _confidence?: "high" | "low" },
  ) => PromiseLike<{ data: unknown; error: unknown }>;
};

/** Use the caller's authenticated client so suspension and session policy stay authoritative. */
export async function requireAiAccount(db: Db, userId: string) {
  const { data, error } = await db.rpc("is_role_holder", { _user_id: userId });
  return !error && data === true
    ? null
    : {
        ok: false as const,
        code: "account_required" as const,
        error: budgetMessage("account_required"),
      };
}

export async function guardAiText(
  db: SecurityDb,
  userId: string,
  text: string,
  names: string[],
  priorContext = false,
  candidateName = false,
) {
  const code = checkAiScope(text, names, priorContext, candidateName);
  if (!code) return null;
  const { data, error } = await db.rpc("ai_security_record", {
    _user: userId,
    _code: code,
    _confidence: aiScopeConfidence(text, names, priorContext, candidateName) ?? "high",
  });
  if (error || !data)
    log.error("ai.security_record_failed", {
      scope_code: code,
      code: error ? dbErrorCode(error as { code?: unknown }) : "no_data",
    });
  const blocked = !error && data ? (data as Blocked) : { code, retry_after: 0 };
  return {
    ok: false as const,
    code: blocked.code,
    retryAfter: blocked.retry_after,
    error: budgetMessage(blocked.code, blocked.retry_after),
  };
}
