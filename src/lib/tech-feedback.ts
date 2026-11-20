import { z } from "zod";

/** Reason codes stored by the database (`tech_feedback.reasons`). */
export const FEEDBACK_REASONS = [
  { id: "outdated", label: "Outdated" },
  { id: "missing_info", label: "Missing info" },
  { id: "unclear", label: "Unclear guidance" },
  { id: "wrong_ring", label: "Wrong ring" },
] as const;
export type FeedbackReason = (typeof FEEDBACK_REASONS)[number]["id"];
export const FEEDBACK_COMMENT_MAX = 500;
export const MAX_FEEDBACK_BODY = 2048;
export const FEEDBACK_WINDOW_DAYS = 30;
const REASON_IDS = FEEDBACK_REASONS.map((r) => r.id) as [FeedbackReason, ...FeedbackReason[]];
const BROWSER_TOKEN = /^[A-Za-z0-9_-]{22,64}$/;

/** Same rules as `tech_feedback_submit`; the database re-checks every one of them. */
export const feedbackBodySchema = z
  .object({
    itemId: z.string().min(1).max(120),
    helpful: z.boolean(),
    reasons: z.array(z.enum(REASON_IDS)).max(4).default([]),
    comment: z
      .string()
      .max(FEEDBACK_COMMENT_MAX)
      .refine((c) => !/[<>]/.test(c), "no HTML")
      .optional(),
    browser: z.string().regex(BROWSER_TOKEN),
  })
  .strict()
  .refine((b) => new Set(b.reasons).size === b.reasons.length, "duplicate reason")
  .refine((b) => !b.helpful || (b.reasons.length === 0 && !b.comment?.trim()), {
    message: "reasons only when not helpful",
  });
export type FeedbackBody = z.infer<typeof feedbackBodySchema>;

export function parseFeedbackBody(raw: string): FeedbackBody | null {
  if (!raw || raw.length > MAX_FEEDBACK_BODY) return null;
  try {
    const r = feedbackBodySchema.safeParse(JSON.parse(raw));
    if (!r.success) return null;
    const comment = r.data.comment?.trim();
    return comment ? { ...r.data, comment } : { ...r.data, comment: undefined };
  } catch {
    return null;
  }
}

export const feedbackStatusCode: Record<string, number> = {
  accepted: 202,
  duplicate: 409,
  disabled: 403,
  rejected: 400,
};

/** Strips characters the server refuses so typing "<" never blocks a submission. */
export function cleanFeedbackComment(c: string): string {
  return c.replace(/[<>]/g, "").slice(0, FEEDBACK_COMMENT_MAX);
}

const TOKEN_KEY = "radar-feedback-browser-v1";
const VOTES_KEY = "radar-feedback-votes-v1";

/** Random per-browser token; the server stores only a salted hash of it. */
export function browserToken(storage: Pick<Storage, "getItem" | "setItem"> = localStorage): string {
  const existing = storage.getItem(TOKEN_KEY);
  if (existing && BROWSER_TOKEN.test(existing)) return existing;
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const token = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  storage.setItem(TOKEN_KEY, token);
  return token;
}

type VoteLog = Record<string, number>;
function readVotes(storage: Pick<Storage, "getItem">): VoteLog {
  try {
    const v = JSON.parse(storage.getItem(VOTES_KEY) ?? "{}") as unknown;
    return v && typeof v === "object" ? (v as VoteLog) : {};
  } catch {
    return {};
  }
}
/** Display hint only: the database decides whether a vote is a duplicate. */
export function recentlyVoted(
  itemId: string,
  storage: Pick<Storage, "getItem"> = localStorage,
  now = Date.now(),
): boolean {
  const at = readVotes(storage)[itemId];
  return typeof at === "number" && now - at < FEEDBACK_WINDOW_DAYS * 86400000;
}
export function rememberVote(
  itemId: string,
  storage: Pick<Storage, "getItem" | "setItem"> = localStorage,
  now = Date.now(),
) {
  const cutoff = now - FEEDBACK_WINDOW_DAYS * 86400000;
  const log = Object.fromEntries(
    Object.entries(readVotes(storage)).filter(([, at]) => typeof at === "number" && at > cutoff),
  );
  log[itemId] = now;
  storage.setItem(VOTES_KEY, JSON.stringify(log));
}

export interface FeedbackReportRow {
  itemId: string;
  name: string;
  votes: number;
  helpful: number;
  notHelpful: number;
  helpfulPct: number;
  lastAt: string;
  reasons: Partial<Record<FeedbackReason, number>>;
  comments: { text: string; at: string }[];
}
export interface FeedbackReport {
  rows: FeedbackReportRow[];
  totals: { votes: number; helpful: number; comments: number };
}
export interface FeedbackSummaryItem {
  id: string;
  name: string;
  votes: number;
  helpfulPct: number;
  reasons: { reason: FeedbackReason; count: number }[];
}
export const FEEDBACK_PERIODS = [7, 30, 90, 365] as const;

/** Reasons ordered by count (ties by fixed order) for compact display. */
export function topReasons(r: FeedbackReportRow["reasons"], limit = 3) {
  return FEEDBACK_REASONS.map((x) => ({ id: x.id, label: x.label, count: r[x.id] ?? 0 }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}
