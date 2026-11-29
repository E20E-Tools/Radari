import { apiHead } from "@/lib/public-api";
import { guardFeatureRoute } from "@/lib/feature-provider";
import { createFileRoute, redirect } from "@tanstack/react-router";

// Requests now live in one place; keep the old address working.
export const Route = createFileRoute("/_authenticated/manage_/requests")({
  staticData: { sitemap: false, feature: "requests" },
  head: () =>
    apiHead(
      "Request Review Redirect — E20E Tools",
      "Technology request review now lives in the requests hub.",
    ),
  beforeLoad: async () => {
    await guardFeatureRoute("requests");
    throw redirect({ to: "/requests", search: { tab: "review" } });
  },
});
