import { createFileRoute } from "@tanstack/react-router";
import { guardFeatureRoute } from "@/lib/feature-provider";
import { SecurityAuditPage } from "@/components/SecurityAuditPage";

// Open to active admins and named security viewers; every server/database call re-checks access.
export const Route = createFileRoute("/_authenticated/security")({
  staticData: { sitemap: false, feature: "security_audit" },
  beforeLoad: () => guardFeatureRoute("security_audit"),
  head: () => ({
    meta: [
      { title: "Security audit — Tech Radar" },
      {
        name: "description",
        content:
          "Read-only security audit: unauthorized attempts, rate limits, sensitive admin changes and sign-in activity.",
      },
      { property: "og:title", content: "Security audit — Tech Radar" },
      {
        property: "og:description",
        content: "Security events and investigation for the technology radar administrators.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SecurityAuditPage,
});
