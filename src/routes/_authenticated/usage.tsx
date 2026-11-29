import { createFileRoute } from "@tanstack/react-router";
import { guardFeatureRoute } from "@/lib/feature-provider";
import { UsageDiscoveryPage } from "@/components/UsageDiscoveryPage";

// Editors and admins; the server functions and database routines re-check the role on every call.
export const Route = createFileRoute("/_authenticated/usage")({
  staticData: { sitemap: false, feature: "usage_discovery" },
  beforeLoad: () => guardFeatureRoute("usage_discovery"),
  head: () => ({
    meta: [
      { title: "Technology usage — Tech Radar" },
      {
        name: "description",
        content: "Which repositories use each technology, and where the radar and the code differ.",
      },
      { property: "og:title", content: "Technology usage — Tech Radar" },
      {
        property: "og:description",
        content: "Technology usage discovered from dependency manifests.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: UsageDiscoveryPage,
});
