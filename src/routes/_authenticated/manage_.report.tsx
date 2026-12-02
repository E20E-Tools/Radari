import { guardFeatureRoute } from "@/lib/feature-provider";
import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/manage_/report")({
  staticData: { sitemap: false, feature: "reports_activity" },
  beforeLoad: async () => {
    await guardFeatureRoute("reports_activity");
    throw redirect({
      to: "/manage",
      search: { section: "activity", tab: "reports" },
      replace: true,
    });
  },
  head: () => ({
    meta: [
      { title: "Reports — Tech Radar" },
      {
        name: "description",
        content:
          "Select, filter and export radar reports, activity and visitor analytics in one place.",
      },
      { property: "og:title", content: "Reports — Tech Radar" },
      {
        property: "og:description",
        content:
          "Select, filter and export radar reports, activity and visitor analytics in one place.",
      },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});
