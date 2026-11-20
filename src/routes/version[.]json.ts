import { createFileRoute } from "@tanstack/react-router";
import { BUILD_ID } from "@/lib/build-id";

/** Public build identifier for the new-version notice. Contains only the opaque build ID. */
export const Route = createFileRoute("/version.json")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async () =>
        new Response(JSON.stringify({ buildId: BUILD_ID }), {
          headers: {
            "content-type": "application/json; charset=utf-8",
            "cache-control": "no-store",
            "x-content-type-options": "nosniff",
          },
        }),
    },
  },
});
