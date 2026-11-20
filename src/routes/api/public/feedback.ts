import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { log, requestId } from "@/lib/logger";
import { readBodyLimited } from "@/lib/read-body";
import { isAllowedOrigin } from "@/lib/analytics";
import { feedbackStatusCode, MAX_FEEDBACK_BODY, parseFeedbackBody } from "@/lib/tech-feedback";
import { typedRpc } from "@/lib/typed-rpc";

const headers = { "Cache-Control": "no-store" };

type Caller = { userId: string; supabase: unknown };
/** Verifies an optional bearer token; returns undefined for guests and null for a bad token. */
async function signedInUser(request: Request): Promise<Caller | undefined | null> {
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return undefined;
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key || token.split(".").length !== 3) return null;
  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: { Authorization: `Bearer ${token}` },
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`)
          h.delete("Authorization");
        h.set("apikey", key);
        return fetch(input, { ...init, headers: h, signal: AbortSignal.timeout(8000) });
      },
    },
  });
  const { data, error } = await db.auth.getUser(token);
  return error || !data.user ? null : { userId: data.user.id, supabase: db };
}

// "Was this page helpful?" votes. Anonymous writes go only through this service-role route:
// same-origin, capped body, fail-closed rate limit, and server-side one-vote-per-30-days.
export const Route = createFileRoute("/api/public/feedback")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!isAllowedOrigin(request.headers, request.url)) {
          const { recordSecurityEvent } = await import("@/lib/security-events.server");
          await recordSecurityEvent(request, {
            category: "origin_rejected",
            severity: "low",
            action: "cross_origin_post",
            resource: "/api/public/feedback",
            trust: "server",
            details: `origin ${(request.headers.get("origin") ?? "none").slice(0, 120)}`,
          });
          return Response.json({ status: "rejected" }, { status: 403, headers });
        }
        const caller = await signedInUser(request);
        const userId = caller?.userId;
        if (caller === null)
          return Response.json({ error: "Sign in again" }, { status: 401, headers });
        const { checkRateLimit, checkRateLimitKey, tooManyRequests, limiterUnavailable } =
          await import("@/lib/rate-limit");
        const rate = userId
          ? await checkRateLimitKey(userId, "feedback", "authenticated", true)
          : await checkRateLimit(request, "feedback", "anonymous", true);
        if (rate.unavailable) return limiterUnavailable(rate);
        if (!rate.allowed) return tooManyRequests(rate, request.headers.get("accept-language"));
        const raw = await readBodyLimited(request.body, MAX_FEEDBACK_BODY);
        const body = raw === null ? null : parseFeedbackBody(raw);
        if (!body) return Response.json({ status: "rejected" }, { status: 400, headers });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        // Audience limits set by admins apply to guests and accounts alike.
        const { requireFeature } = await import("@/lib/features.server");
        try {
          await requireFeature("tech_feedback", caller);
        } catch {
          return Response.json({ status: "disabled" }, { status: 403, headers });
        }
        const { data, error } = await typedRpc(supabaseAdmin, "tech_feedback_submit", {
          _item: body.itemId,
          _helpful: body.helpful,
          _reasons: body.reasons,
          _comment: body.comment ?? null,
          _browser: body.browser,
          _user: userId ?? null,
        });
        if (error) {
          log.error("feedback_submit_failed", {
            message: error.message,
            request_id: requestId(request.headers),
          });
          return Response.json({ status: "error" }, { status: 503, headers });
        }
        const status = String(data ?? "rejected");
        return Response.json({ status }, { status: feedbackStatusCode[status] ?? 400, headers });
      },
    },
  },
});
