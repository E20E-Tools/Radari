import { createFileRoute } from "@tanstack/react-router";
import { apiHead, publicOptions } from "@/lib/public-api";
import { readPublicApi } from "@/lib/public-api.server";
export const Route = createFileRoute("/api/public/v1/technologies")({
  staticData: { sitemap: false },
  head: () =>
    apiHead("Technology API — Tech Radar", "Public v1 technology api for the technology radar."),
  server: {
    handlers: {
      OPTIONS: publicOptions,
      GET: ({ request }) => readPublicApi(request, "technologies"),
    },
  },
});
