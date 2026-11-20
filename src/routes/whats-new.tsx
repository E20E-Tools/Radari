import { apiHead } from "@/lib/public-api";
import { createFileRoute, redirect } from "@tanstack/react-router";

// Radar editions were retired (Oct 2026); visitors always see live approved data.
// The old address forwards to History so shared links keep working.
export const Route = createFileRoute("/whats-new")({
  staticData: { sitemap: false },
  head: () =>
    apiHead(
      "Technology Updates Redirect — E20E Tools",
      "Technology updates are available in radar history.",
    ),
  beforeLoad: () => {
    throw redirect({ to: "/history" });
  },
});
