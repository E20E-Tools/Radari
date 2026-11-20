import { createFileRoute } from "@tanstack/react-router";
import { apiHead, publicOptions } from "@/lib/public-api";
import { readPublicApi } from "@/lib/public-api.server";
export const Route = createFileRoute("/api/public/v1/editions")({
  staticData: { sitemap: false },
  head: () =>
    apiHead(
      "Retired editions API — E20E Tools",
      "Retired endpoint. Use the live technologies API instead.",
    ),
  server: {
    handlers: { OPTIONS: publicOptions, GET: ({ request }) => readPublicApi(request, "editions") },
  },
});
