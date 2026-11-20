import { createFileRoute } from "@tanstack/react-router";
import { MembersPage } from "@/components/committee/MembersPage";
import { committeeHead } from "@/components/committee/head";

export const Route = createFileRoute("/_authenticated/manage_/committee/members")({
  staticData: { sitemap: false },
  head: () => committeeHead("Members and roles", "Committee members, their roles and quorum."),
  component: MembersPage,
});
