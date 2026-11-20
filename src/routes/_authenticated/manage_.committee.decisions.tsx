import { createFileRoute } from "@tanstack/react-router";
import { DecisionsPage } from "@/components/committee/DecisionsPage";
import { committeeHead } from "@/components/committee/head";

export const Route = createFileRoute("/_authenticated/manage_/committee/decisions")({
  staticData: { sitemap: false },
  head: () =>
    committeeHead(
      "Decisions",
      "Searchable register of committee decisions with their radar status and minutes export.",
    ),
  component: DecisionsPage,
});
