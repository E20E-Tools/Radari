import { createFileRoute } from "@tanstack/react-router";
import { apiHead, publicOptions } from "@/lib/public-api";
import { readPublicApi } from "@/lib/public-api.server";
export const Route = createFileRoute("/api/public/v1/technologies/$id")({
  staticData: { sitemap: false },
  head: () =>
    apiHead(
      "Technology detail API — Tech Radar",
      "Public v1 technology detail api for the technology radar.",
    ),
  server: {
    handlers: {
      OPTIONS: publicOptions,
      GET: ({ request, params }) => readPublicApi(request, "technology", params.id),
    },
  },
});
