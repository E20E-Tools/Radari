import { createFileRoute } from "@tanstack/react-router";
import { guardFeatureRoute } from "@/lib/feature-provider";
import { DependencyMonitoringPage } from "@/components/DependencyMonitoringPage";

// Active admins only; the server function and database routine re-check access on every call.
export const Route = createFileRoute("/_authenticated/dependency-monitoring")({
  staticData: { sitemap: false, feature: "dependency_monitoring" },
  beforeLoad: () => guardFeatureRoute("dependency_monitoring"),
  head: () => ({
    meta: [
      { title: "Dependency monitoring — Tech Radar" },
      {
        name: "description",
        content: "Dependency scan reports and known vulnerability findings for administrators.",
      },
      { property: "og:title", content: "Dependency monitoring — Tech Radar" },
      {
        property: "og:description",
        content: "Latest dependency scan status and vulnerability findings.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DependencyMonitoringPage,
});
