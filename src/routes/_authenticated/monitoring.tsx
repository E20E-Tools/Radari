import { createFileRoute } from "@tanstack/react-router";
import { guardFeatureRoute } from "@/lib/feature-provider";
import { MonitoringPage } from "@/components/MonitoringPage";

// Open to active admins and security viewers; every server/database call re-checks access.
export const Route = createFileRoute("/_authenticated/monitoring")({
  staticData: { sitemap: false, feature: "ops_monitoring" },
  beforeLoad: () => guardFeatureRoute("ops_monitoring"),
  head: () => ({
    meta: [
      { title: "Monitoring — Tech Radar" },
      {
        name: "description",
        content: "Application errors and service health for the technology radar administrators.",
      },
      { property: "og:title", content: "Monitoring — Tech Radar" },
      {
        property: "og:description",
        content: "Error tracking, service status, uptime and incidents for administrators.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: MonitoringPage,
});
