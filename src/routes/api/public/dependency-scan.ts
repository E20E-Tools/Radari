import { createFileRoute } from "@tanstack/react-router";

// CI dependency-scan summaries (HMAC-signed, replay-protected). Service-only database ingestion;
// recipients are always active admins chosen by the database, never by the payload. Responses carry
// status codes only. Off unless the `dependency_monitoring` feature and the ingest secret are set.
export const Route = createFileRoute("/api/public/dependency-scan")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const len = Number(request.headers.get("content-length") ?? "0");
        const { MAX_INGEST_BYTES, DEFAULT_REPOSITORY, verifyIngest } =
          await import("@/lib/dependency-ingest");
        if (!Number.isFinite(len) || len > MAX_INGEST_BYTES)
          return Response.json({ error: "too_large" }, { status: 413 });
        const { readTextCapped } = await import("@/lib/dependency-ingest-read");
        const body = await readTextCapped(request, MAX_INGEST_BYTES);
        if (body === null) return Response.json({ error: "too_large" }, { status: 413 });
        const check = await verifyIngest({
          headers: request.headers,
          body,
          secret: process.env["DEPENDENCY_SCAN_INGEST_SECRET"],
          repository: process.env["DEPENDENCY_SCAN_REPOSITORY"] || DEFAULT_REPOSITORY,
        });
        if (!check.ok) return Response.json({ error: check.code }, { status: check.status });
        const { jobFeatureAllowed } = await import("@/lib/features.server");
        if (!(await jobFeatureAllowed("dependency_monitoring")))
          return Response.json({ error: "feature_disabled" }, { status: 404 });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.rpc("dependency_scan_ingest", {
          _report: check.payload,
          _nonce: check.nonce,
          _sent_at: check.sentAt.toISOString(),
        });
        if (error) {
          const code = /replay/.test(error.message)
            ? "replay"
            : /stale/.test(error.message)
              ? "stale"
              : "rejected";
          return Response.json({ error: code }, { status: code === "rejected" ? 400 : 409 });
        }
        const r = (data ?? {}) as { new_advisories?: number; notified?: number };
        return Response.json({
          ok: true,
          new_advisories: r.new_advisories ?? 0,
          notified: r.notified ?? 0,
        });
      },
    },
  },
});
