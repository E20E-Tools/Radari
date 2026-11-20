import { createFileRoute, redirect } from "@tanstack/react-router";

/** Integration Center lives in Settings; the old URL keeps working. */
export const Route = createFileRoute("/_authenticated/manage_/integrations")({
  staticData: { sitemap: false },
  beforeLoad: () => {
    throw redirect({ to: "/manage", search: { section: "integrations" }, replace: true });
  },
});
