import { createFileRoute } from "@tanstack/react-router";
import { apiHead, publicOptions } from "@/lib/public-api";
import { readPublicApi } from "@/lib/public-api.server";
export const Route = createFileRoute("/api/public/v1/openapi.json")({
  staticData: { sitemap: false },
  head: () =>
    apiHead(
      "OpenAPI specification — Tech Radar",
      "Public v1 openapi specification for the technology radar.",
    ),
  server: {
    handlers: { OPTIONS: publicOptions, GET: ({ request }) => readPublicApi(request, "openapi") },
  },
});
