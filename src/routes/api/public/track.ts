import { log, requestId } from "@/lib/logger";
import { readBodyLimited } from "@/lib/read-body";
import { createFileRoute } from "@tanstack/react-router";
import {
  clientKey,
  isAllowedOrigin,
  MAX_TRACK_BODY,
  parseTrackBody,
  statusCode,
} from "@/lib/analytics";
import { typedRpc } from "@/lib/typed-rpc";

// Public visitor-analytics ingestion: validated, de-duplicated and rate limited in the database.
export const Route = createFileRoute("/api/public/track")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { checkRateLimit, tooManyRequests, limiterUnavailable } =
          await import("@/lib/rate-limit");
        // Anonymous write: fail closed while the limiter is unavailable.
        const rate = await checkRateLimit(request, "track", "anonymous", true);
        if (rate.unavailable) return limiterUnavailable(rate);
        if (!rate.allowed) return tooManyRequests(rate, request.headers.get("accept-language"));
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const key = clientKey(request.headers);
        let body = null;
        if (isAllowedOrigin(request.headers, request.url)) {
          const raw = await readBodyLimited(request.body, MAX_TRACK_BODY);
          if (raw !== null) body = parseTrackBody(raw);
        } else {
          const { recordSecurityEvent } = await import("@/lib/security-events.server");
          await recordSecurityEvent(request, {
            category: "origin_rejected",
            severity: "low",
            action: "cross_origin_post",
            resource: "/api/public/track",
            trust: "server",
            details: `origin ${(request.headers.get("origin") ?? "none").slice(0, 120)}`,
          });
        }
        const { data, error } = await typedRpc(supabaseAdmin, "ingest_radar_event", {
          _kind: body?.kind ?? "invalid",
          _query: body?.query ?? null,
          _client: key,
          _results: body?.kind === "search" ? (body.results ?? null) : null,
        });
        if (error) {
          log.error("track_ingest_failed", {
            message: error.message,
            request_id: requestId(request.headers),
          });
          return Response.json({ status: "error" }, { status: 503 });
        }
        const status = String(data ?? "rejected");
        return Response.json(
          { status },
          { status: statusCode[status] ?? 400, headers: { "Cache-Control": "no-store" } },
        );
      },
    },
  },
});
