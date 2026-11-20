# Spec Delta: Simple AI settings — V2.1

Status: implemented (2026-11-20, migration 0122_ai_simplify)

## Objective

The owner wants the AI administration reduced to what is actually used:

1. **Provider and key** — choose the AI provider/model and its key.
2. **Limits for regular users only** — signed-in non-admins get a request limit. Admins and
   site services (AI Suggest, monthly review, AI Trends and other scheduled jobs) are never limited.

Usage is logged as requests and token counts only. Prices, spend caps, budget reservations,
cost analytics and everything that depends on them are removed.

## Current Behavior

- `ai_begin*` / `ai_finish*` gate every call with per-user and organisation counts, a monthly
  USD cap, cost holds, priced models (`ai_model_prices`, `ai_price_versions`), a failure breaker,
  warning thresholds and a configurable `max_output_tokens` (800 today, which truncates
  reasoning models such as gpt-6.2-sol and broke AI Suggest).
- Settings > AI has three tabs: Provider & budget, Usage & pricing, Protection.

## New Behavior

### Settings > AI (one page, two cards)

1. **Provider** — provider/base URL, model, response speed, and the key status. The key itself stays
   a hosting secret (e.g. Vercel `OPENAI_API_KEY`) and is never stored in the database; the card names
   the required secret and shows whether it is present.
2. **User limits** — limit numbers for regular users (shape decided by the owner) and a
   read-only usage table: date, user, feature, model, status, input tokens, output tokens.

### Gate

- One database function decides: admin or service → allowed, no counting limit;
  regular user → allowed while under their limit, otherwise a clear "limit reached" message.
- Fixed safety limits move into code (not settings): request timeout, maximum input size,
  reply length per feature (large enough for reasoning models).
- Every call writes one `ai_usage` row: user (or service), feature, model, status, tokens in/out.

### Removed

- Tables: `ai_model_prices`, `ai_price_versions`, `ai_budget_settings` (replaced by a small
  `ai_user_limits` row), and cost/price columns on `ai_usage`.
- Functions: price, cost-hold, spend, threshold, breaker and cost-report functions.
- UI: AiBudgetSection, AiCostAnalytics, ai-cost-charts, AiStatsSection (folded into the usage
  table), cost exports, the "model has no price" error.

## Success Criteria

- AI Suggest "Run now" produces suggestions with gpt-6.2-sol (no truncation, no price error).
- An admin can make unlimited assistant requests; a regular user is stopped at their limit.
- Settings > AI shows exactly two cards; no price, USD or budget wording anywhere in the app.
- Usage table lists each AI request with token counts.
- All tests pass; tests for removed features are removed, new gate tests added.
- Live site radar.e20e.tools and its database are untouched (V2 only).

## Boundaries

- Ask first: dropping tables/columns (approved by the owner in this request; done by migration).
- Never: store the key in the browser, return it to the client, or log prompts.
- The interactive assistant still reads with the caller's own permissions.

## Decisions (owner, 2026-11-20)

- Limit shape: one number, AI requests per user per day.
- Regular users: everyone who is not an active admin (viewers and editors).
- Protection: automatic abuse protection stays, with no settings tab or screen.
- Old usage rows: kept; cost and price columns are dropped.
