import { apiHead } from "@/lib/public-api";
import { createFileRoute, redirect } from "@tanstack/react-router";

// Radar editions were retired (Oct 2026); visitors always see live approved data.
// The old address forwards to History so shared links keep working.
export const Route = createFileRoute("/editions")({
  staticData: { sitemap: false },
  head: () =>
    apiHead(
      "Radar History Redirect — E20E Tools",
      "Retired editions redirect to the technology radar history.",
    ),
  beforeLoad: () => {
    throw redirect({ to: "/history" });
  },
});
