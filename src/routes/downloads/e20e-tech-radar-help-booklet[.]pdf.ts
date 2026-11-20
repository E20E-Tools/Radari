import { createFileRoute } from "@tanstack/react-router";
import booklet from "@/assets/documents/help-booklet.pdf.asset.json";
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
        // Header deadline only; the body streams through to the visitor. No redirects followed.
        const response = await fetch(new URL(booklet.url, "https://radar.e20e.tools"), {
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
