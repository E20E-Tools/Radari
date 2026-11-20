import { createFileRoute } from "@tanstack/react-router";
import { OverviewPage } from "@/components/committee/OverviewPage";
import { committeeHead } from "@/components/committee/head";

export const Route = createFileRoute("/_authenticated/manage_/committee/")({
  staticData: { sitemap: false },
  head: () =>
    committeeHead("Overview", "What needs a decision, the next meeting and overdue follow-ups."),
  component: OverviewPage,
});
