import { createFileRoute } from "@tanstack/react-router";
import { publicHealth } from "@/lib/public-health.server";

export const Route = createFileRoute("/api/public/health")({
  staticData: { sitemap: false },
  server: { handlers: { GET: () => publicHealth() } },
});
