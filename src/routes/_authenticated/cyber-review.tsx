import { createFileRoute } from "@tanstack/react-router";
import { CyberWorkPage } from "@/components/CyberWorkPage";
import { guardFeatureRoute } from "@/lib/feature-provider";

// Cybersecurity approvers and admins; the database (cyber_worklist) re-checks access on every read.
export const Route = createFileRoute("/_authenticated/cyber-review")({
  staticData: { sitemap: false, feature: "requests" },
  beforeLoad: () => guardFeatureRoute("requests"),
  head: () => ({
    meta: [
      { title: "Cybersecurity work list — Tech Radar" },
      {
        name: "description",
        content:
          "Requests waiting for cybersecurity clearance and technologies due a security re-check.",
      },
      { property: "og:title", content: "Cybersecurity work list — Tech Radar" },
      { property: "og:description", content: "Work list for Cybersecurity approvers." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CyberWorkPage,
});
