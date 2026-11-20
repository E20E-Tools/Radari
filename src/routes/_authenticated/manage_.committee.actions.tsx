import { createFileRoute } from "@tanstack/react-router";
import { ActionsPage } from "@/components/committee/ActionsPage";
import { committeeHead } from "@/components/committee/head";

export const Route = createFileRoute("/_authenticated/manage_/committee/actions")({
  staticData: { sitemap: false },
  head: () =>
    committeeHead("Follow-ups", "Committee follow-ups with owners, due dates and overdue alerts."),
  component: ActionsPage,
});
