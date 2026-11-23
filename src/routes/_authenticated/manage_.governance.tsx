import { AdminMfaRequired } from "@/components/AdminMfaRequired";
import { createFileRoute } from "@tanstack/react-router";
import { GovernancePage } from "@/components/GovernancePage";

export const Route = createFileRoute("/_authenticated/manage_/governance")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Governance center — Tech Radar" },
      {
        name: "description",
        content:
          "Admin-only security and compliance status, pre-publish checks, operational health and admin change review.",
      },
      { property: "og:title", content: "Governance center — Tech Radar" },
      {
        property: "og:description",
        content: "Security, publishing checks, health and four-eyes review of admin changes.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <AdminMfaRequired>
      <GovernancePage />
    </AdminMfaRequired>
  ),
});
