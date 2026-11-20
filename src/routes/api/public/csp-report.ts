import { log } from "@/lib/logger";
import { createFileRoute } from "@tanstack/react-router";
import { readBodyLimited } from "@/lib/read-body";

/** Receives browser reports for the report-only script policy. Rate limited; records a scrubbed client_reported security event plus a log line. */
export const Route = createFileRoute("/api/public/csp-report")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { checkRateLimit } = await import("@/lib/rate-limit");
        // Anonymous write: fail closed (report dropped) while the limiter is unavailable.
        const rate = await checkRateLimit(request, "csp-report", "anonymous", true);
        if (!rate.allowed) return new Response(null, { status: 204 });
        const body = await readBodyLimited(request.body, 8_000);
        if (body) {
          try {
            const raw = JSON.parse(body) as Record<string, unknown>;
            const r = (raw["csp-report"] ?? raw) as Record<string, unknown>;
            const directive = String(
              r["violated-directive"] ?? r["effective-directive"] ?? "",
            ).slice(0, 80);
            const { recordSecurityEvent } = await import("@/lib/security-events.server");
            await recordSecurityEvent(request, {
              category: "csp_violation",
              severity: "info",
              action: directive || "csp_report",
              resource:
                String(r["document-uri"] ?? "")
                  .split("?")[0]
                  ?.slice(0, 200) ?? "",
              trust: "client_reported",
              source: "browser_report",
              details: `blocked ${
                String(r["blocked-uri"] ?? "")
                  .split("?")[0]
                  ?.slice(0, 200) ?? ""
              }`,
            });
            log.warn("csp_report", {
              directive: String(r["violated-directive"] ?? r["effective-directive"] ?? "").slice(
                0,
                80,
              ),
              blocked: String(r["blocked-uri"] ?? "").slice(0, 200),
              page: String(r["document-uri"] ?? "")
                .split("?")[0]
                ?.slice(0, 200),
            });
          } catch {
            /* ignore malformed reports */
          }
        }
        return new Response(null, { status: 204 });
      },
    },
  },
});
