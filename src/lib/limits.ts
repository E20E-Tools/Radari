/**
 * Named limits used across the app, in one place.
 * AI_BLOCK mirrors the values enforced by the database function `ai_security_record`;
 * `limits.test.ts` fails if the two drift apart.
 */
export const PAGE_LIMITS = { maxPageSize: 100, maxKeyedPageSize: 500, maxListRows: 500 } as const;

export const REQUEST_LIMITS = { anonymous: 10, authenticated: 100, api_key: 1000 } as const;

export const AI_BLOCK = {
  /** Off-topic or unsafe questions within the window before an AI-only block. */
  scopeViolations: 5,
  scopeWindowMinutes: 10,
  /** Rate-limit or busy hits within the window before an AI-only block. */
  rateViolations: 10,
  rateWindowMinutes: 1,
  blockMinutes: 15,
} as const;

export const AI_LIMITS = {
  fastTokens: 300,
  balancedTokens: 700,
  detailedTokens: 1500,
  reasoningHeadroom: 600,
  maxStreamChars: 20000,
  maxContextItems: 2000,
  maxTurns: 12,
} as const;
