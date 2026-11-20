# AI Acceptable-Use Policy & Limits Review (Nov 5, 2026)

Read-only review of the AI usage policy and limits. No production changes were made;
all verification ran against disposable databases (98 isolated tests pass).

## Current enforcement (all server-side, in `ai_begin_budget_core`)

| Limit               | Default            | Scope        | Notes                                    |
| ------------------- | ------------------ | ------------ | ---------------------------------------- |
| `user_per_minute`   | 6                  | per user     | staff bypass (approved preference)       |
| `user_daily`        | 100                | per user     | staff bypass                             |
| `user_monthly`      | 1500               | per user     | staff bypass                             |
| `org_daily`         | 1000               | organisation | applies to everyone incl. staff          |
| `org_monthly`       | 20000              | organisation | applies to everyone                      |
| `org_monthly_usd`   | $20                | organisation | atomic worst-case hold vs. priced models |
| `user_concurrent`   | 2                  | per user     | in-flight calls                          |
| `org_concurrent`    | 10                 | organisation | in-flight calls                          |
| `max_input_chars`   | 12000              | per request  | hard refusal `too_long`                  |
| `max_output_tokens` | 800                | per request  | DB gate always wins over caller request  |
| `timeout_ms`        | 30000              | per request  | end-to-end deadline via http-guard       |
| breaker             | 5 failures / 120 s | provider     | cooldown after consecutive failures      |

## Acceptable-use scope guard (`ai-protection.ts`)

- Assistant answers only Technology Radar / enterprise-technology topics; off-topic and
  mixed requests are refused, even when a technology name is present.
- Prompt-injection patterns (ignore instructions, reveal system prompt, jailbreak) and
  unsafe requests (credential theft, malware) are refused in English and Arabic.
- User/radar text is treated as untrusted data, never instructions.
- Conversation history forwarded to the model is screened turn-by-turn and capped at
  6000 chars; dropped turns lose their paired reply.

## Assessment

The policy is coherent and defence-in-depth: personal quotas, organisation quotas,
a dollar ceiling with atomic holds, concurrency caps, input/output caps, timeouts,
a circuit breaker, and a scope guard all enforce at the database boundary, so no
client path can bypass them. Staff (admin/editor) bypass covers personal request
counts only — organisation and spend safeguards still apply, matching the approved
preference. `log_prompts` defaults to off (privacy-preserving).

## Gaps and recommendations (no changes applied)

1. **No per-hour user limit.** Per-minute (6) + daily (100) bound burst and sustained
   use adequately; an hourly cap would add little. Not recommended.
2. **Unpriced models under a dollar limit are refused** (`model_unpriced`) — correct;
   keep the admin pricing workflow as the resolution path.
3. **Documentation:** this file is now the single summary of the policy; the Settings →
   AI panel remains the operational control surface.
4. Defaults are reasonable for a small organisation; if usage grows, raise
   `org_monthly_usd` deliberately rather than relaxing count quotas.

## Verification

- `ai-cost-hold.db.test.ts`, `ai-protection.db.test.ts`, `ai-usage-permissions.db.test.ts`:
  98/98 pass on a throwaway database (quota refusal codes, retry-after values, staff
  bypass scope, spend holds, token estimation, admin-only budget changes, safe public
  policy projection).
- Unit suites: 916 + 88 pass; typecheck and lint clean.
