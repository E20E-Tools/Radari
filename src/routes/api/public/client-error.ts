import { createFileRoute } from "@tanstack/react-router";
import { readBodyLimited } from "@/lib/read-body";
import { isAllowedOrigin } from "@/lib/analytics";
import { MAX_CLIENT_ERROR_BODY } from "@/lib/error-monitoring";

// Browser error ingestion: same-origin only, 8 KB cap, schema-validated, rate limited in the
// database, redacted before storage and always marked client_reported (untrusted).
// Responds 204 regardless of outcome so it reveals nothing.
const done = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

export const Route = createFileRoute("/api/public/client-error")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!isAllowedOrigin(request.headers, request.url) || !request.headers.get("origin"))
          return done();
        const { checkRateLimit } = await import("@/lib/rate-limit");
        // Anonymous write: fail closed while the limiter is unavailable.
        const rate = await checkRateLimit(request, "client_error", "anonymous", true);
        if (rate.unavailable) return new Response(null, { status: 503 });
        if (!rate.allowed) return new Response(null, { status: 429 });
        const { jobFeatureAllowed } = await import("@/lib/features.server");
        if (!(await jobFeatureAllowed("ops_monitoring"))) return done();
        const raw = await readBodyLimited(request.body, MAX_CLIENT_ERROR_BODY);
        if (raw === null) return done();
        const { clientErrorSchema, clientReportToInput } = await import("@/lib/error-monitoring");
        let parsed;
        try {
          parsed = clientErrorSchema.safeParse(JSON.parse(raw));
        } catch {
          return done();
        }
        if (!parsed.success) return done();
        const { recordError } = await import("@/lib/error-monitoring.server");
        await recordError(clientReportToInput(parsed.data), { trust: "client_reported" });
        return done();
      },
    },
  },
});
