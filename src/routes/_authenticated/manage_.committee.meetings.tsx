import { createFileRoute } from "@tanstack/react-router";
import { MeetingsPage } from "@/components/committee/MeetingsPage";
import { committeeHead } from "@/components/committee/head";

export const Route = createFileRoute("/_authenticated/manage_/committee/meetings")({
  staticData: { sitemap: false },
  head: () =>
    committeeHead(
      "Meetings",
      "Plan committee meetings and follow each one through agenda, review, decision and minutes.",
    ),
  component: MeetingsPage,
});
