import { runProviderBatch } from "@/lib/ai-run.server";
import { log } from "@/lib/logger";
import { normalizeItem } from "@/lib/assistant-context";
import {
  MONTHLY_PROMPT_VERSION,
  candidatesPrompt,
  parseCandidates,
  parseReviews,
  periodOf,
  reviewPrompt,
  type RingReview,
} from "@/lib/ai-insights";

/** Budget owner for scheduled runs (not a real account). */
export const SYSTEM_USER = "00000000-0000-0000-0000-000000000000";

/** Output tokens kept for the JSON envelope and summary of each ring-review call. */
export const REVIEW_OVERHEAD_TOKENS = 400;
/** Conservative output tokens one ring review entry needs (ref, ring, reason, source). */
export const REVIEW_TOKENS_PER_ITEM = 90;

/** Items per ring-review call so the expected reply fits the gate's output-token limit. */
export function reviewChunkSize(maxOutputTokens: number): number {
  return Math.max(
    1,
    Math.floor((maxOutputTokens - REVIEW_OVERHEAD_TOKENS) / REVIEW_TOKENS_PER_ITEM),
  );
}

/** Splits items into consecutive chunks, keeping their order. */
export function chunkItems<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out.length ? out : [[]];
}

/** Merges chunk results into the shape one call produces: one review per ref, moves first. */
export function mergeReviews(parts: { summary: string; reviews: RingReview[] }[]): {
  summary: string;
  reviews: RingReview[];
} {
  const seen = new Set<string>();
  const reviews: RingReview[] = [];
  for (const p of parts)
    for (const r of p.reviews) {
      if (seen.has(r.ref)) continue;
      seen.add(r.ref);
      reviews.push(r);
    }
  reviews.sort((a, b) => (a.action === b.action ? 0 : a.action === "move" ? -1 : 1));
  const summary = parts
    .map((p) => p.summary)
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 2000);
  return { summary, reviews };
}

type Kind = "monthly_candidates" | "monthly_ring_review";
type Lang = "en";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

/**
 * Runs the monthly scans (new candidates + ring review) in English (the UI is English-only) and stores them as AI drafts.
 * One budget reservation per kind; the ring review is split into calls that fit the output limit. Scheduled runs skip anything already stored for the month; "force" (admin) adds a fresh draft.
 */
export async function runMonthlyReview(
  db: Db,
  o: { userId: string; force: boolean; keyPrefix: string; now?: Date; scheduled?: boolean },
): Promise<{
  period: string;
  results: { kind: Kind; lang: Lang; status: string; message?: string }[];
}> {
  const period = periodOf(o.now ?? new Date());
  const { data: rows } = await db.from("radar_items_public").select("id, data").limit(2000);
  const items = ((rows ?? []) as { id: string; data: never }[])
    .map((r) => normalizeItem(r.id, r.data))
    .filter((i): i is NonNullable<typeof i> => !!i)
    .slice(0, 300);
  const quadrants = [...new Set(items.map((i) => i.quadrant).filter(Boolean))];
  const results: { kind: Kind; lang: Lang; status: string; message?: string }[] = [];

  run: for (const kind of ["monthly_candidates", "monthly_ring_review"] as Kind[]) {
    for (const lang of ["en"] as Lang[]) {
      if (!o.force) {
        const { data: have } = await db
          .from("ai_suggestions")
          .select("id")
          .eq("kind", kind)
          .eq("lang", lang)
          .eq("period", period)
          .limit(1);
        if (have?.length) {
          results.push({ kind, lang, status: "already_done" });
          continue;
        }
      }
      const candidates = kind === "monthly_candidates";
      // Ring review: items are split so each call's reply fits the database output limit.
      // Candidates: the reply is bounded (max 8 entries), so one call sees the whole radar.
      let chunks: (typeof items)[] = [items];
      const r = await runProviderBatch({
        supabaseAdmin: db,
        userId: o.userId,
        requestKey: `${o.keyPrefix}-${candidates ? "c" : "r"}-${lang}-${period}`.slice(0, 80),
        inputChars: (candidates ? candidatesPrompt(items, quadrants) : reviewPrompt(items)).length,
        plan: (maxOut) => {
          chunks = candidates ? [items] : chunkItems(items, reviewChunkSize(maxOut));
          return chunks.map((c) => ({
            system: candidates ? candidatesPrompt(c, quadrants) : reviewPrompt(c),
            user: "Produce the draft now.",
          }));
        },
        // Each call asks for the database output limit (never more); one reservation covers all calls.
        effort: "low",
        scheduled: o.scheduled === true,
        failOnTruncation: true,
      });
      if (!r.ok) {
        if (r.code === "model_unpriced") {
          // Clear English reason naming the model (budgetMessage); model names carry no secrets.
          log.warn("ai.monthly_review_unpriced", { kind, lang, message: r.error });
          results.push({ kind, lang, status: r.code, message: r.error });
        } else results.push({ kind, lang, status: r.code, message: r.error });
        // Budget, breaker or provider failures stop the whole run; the next run tries again.
        if (r.code !== "duplicate") break run;
        continue;
      }
      let parsed: unknown = null;
      if (candidates) parsed = parseCandidates(r.texts[0] ?? "", items, quadrants);
      else {
        const parts = r.texts.map((t, i) => parseReviews(t, chunks[i] ?? []));
        // Any unreadable chunk discards the whole draft: never save a partial review.
        if (parts.length === chunks.length && parts.every((x) => x !== null))
          parsed = mergeReviews(parts as { summary: string; reviews: RingReview[] }[]);
      }
      if (!parsed) {
        results.push({ kind, lang, status: "unparseable" });
        continue;
      }
      const { error } = await db.from("ai_suggestions").insert({
        kind,
        lang,
        period,
        content: parsed,
        model: r.model,
        provider_host: r.host,
        prompt_version: MONTHLY_PROMPT_VERSION,
        created_by: o.userId,
        scheduled: !!o.scheduled,
      });
      // A concurrent scheduled run already saved this month's draft.
      const dup = (error as { code?: string } | null)?.code === "23505";
      results.push({ kind, lang, status: dup ? "skipped" : error ? "save_failed" : "ok" });
    }
  }
  return { period, results };
}

/**
 * Monthly admin email with the latest suggestions. Prepared but inactive: it only sends
 * when the ai_suggest_email feature switch is turned on AND email secrets are configured.
 * Recipients are active admins; codes only are logged, never addresses or bodies.
 */
export async function sendMonthlySuggestEmail(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any,
  period: string,
): Promise<{ sent: number; skipped?: string }> {
  const { emailConfigured, sendEmail } = await import("./email-sender.server");
  if (!emailConfigured()) return { sent: 0, skipped: "not_configured" };
  const { data: adminIds, error: adminError } = await db.rpc("active_admin_ids");
  if (adminError || !Array.isArray(adminIds) || !adminIds.length)
    return { sent: 0, skipped: "no_admins" };
  const { data: rows } = await db
    .from("ai_suggestions")
    .select("kind, content")
    .in("kind", ["monthly_candidates", "monthly_ring_review"])
    .eq("period", period)
    .order("created_at", { ascending: false })
    .limit(2);
  const candidates = (rows ?? []).find((r: { kind: string }) => r.kind === "monthly_candidates") as
    { content: { summary?: string; candidates?: { name: string; ring: string }[] } } | undefined;
  const reviews = (rows ?? []).find((r: { kind: string }) => r.kind === "monthly_ring_review") as
    | {
        content: {
          summary?: string;
          reviews?: { name: string; current: string; suggested: string; action: string }[];
        };
      }
    | undefined;
  const lines = [
    `Monthly AI suggestions for ${period} are ready for review.`,
    "",
    `New candidates: ${candidates?.content.candidates?.length ?? 0}`,
    ...(candidates?.content.candidates ?? [])
      .slice(0, 8)
      .map((c) => `- ${c.name} (suggested ring: ${c.ring})`),
    "",
    `Ring moves suggested: ${(reviews?.content.reviews ?? []).filter((r) => r.action === "move").length}`,
    ...(reviews?.content.reviews ?? [])
      .filter((r) => r.action === "move")
      .slice(0, 10)
      .map((r) => `- ${r.name}: ${r.current} -> ${r.suggested}`),
    "",
    "Open the AI Suggest page to approve, edit or reject each suggestion.",
  ];
  let sent = 0;
  for (const id of adminIds.slice(0, 20)) {
    const { data: u } = await db.auth.admin.getUserById(String(id));
    const to = u?.user?.email;
    if (!to) continue;
    const res = await sendEmail({
      to: [to],
      subject: `Technology Radar — monthly AI suggestions (${period})`,
      text: lines.join("\n"),
    });
    if (res.ok) sent++;
  }
  log.info("ai.monthly_suggest_email", { period, sent });
  return { sent };
}
