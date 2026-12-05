import { createFileRoute } from "@tanstack/react-router";
import { MEDIA } from "@/lib/media";
import { siteUrl } from "@/lib/site-url";
export const Route = createFileRoute("/downloads/e20e-tech-radar-help-booklet.pdf")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async () => {
        const { requireFeature } = await import("@/lib/features.server");
        try {
          await requireFeature("help_booklet");
        } catch {
          return Response.json({ error: "feature_disabled" }, { status: 404 });
        }
        // Served from this site's own public/media copy at the configured site address, never the
        // request's Host (a proxy that forwards Host must not steer this fetch). Header deadline only;
        // the body streams through to the visitor. No redirects followed.
        const response = await fetch(new URL(MEDIA.helpBooklet, siteUrl()), {
          signal: AbortSignal.timeout(15_000),
          redirect: "manual",
        }).catch(() => null);
        if (!response?.ok) return new Response("Booklet unavailable", { status: 503 });
        return new Response(response.body, {
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": 'attachment; filename="e20e-tech-radar-help-booklet.pdf"',
            "Cache-Control": "no-store",
          },
        });
      },
    },
  },
});
