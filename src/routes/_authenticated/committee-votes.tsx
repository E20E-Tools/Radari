import { createFileRoute } from "@tanstack/react-router";
import { guardFeatureRoute } from "@/lib/feature-provider";
import { MyVotesPage } from "@/components/committee/MyVotesPage";
import { committeeBallotQuery } from "@/components/committee/query";
import { CommitteeError, CommitteeLoading } from "@/components/committee/CommitteeLayout";

// Linked committee members only: the database resolves the caller's own member row; nobody else's.
export const Route = createFileRoute("/_authenticated/committee-votes")({
  staticData: { sitemap: false },
  beforeLoad: () => guardFeatureRoute("governance_committee"),
  loader: ({ context }) => {
    void context.queryClient.ensureQueryData(committeeBallotQuery()).catch(() => {});
  },
  pendingMs: 0,
  pendingComponent: CommitteeLoading,
  errorComponent: CommitteeError,
  head: () => ({
    meta: [
      { title: "My committee votes — Tech Radar" },
      {
        name: "description",
        content: "Vote on governance committee items and declare conflicts of interest.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "My committee votes — Tech Radar" },
      {
        property: "og:description",
        content: "Vote on governance committee items and declare conflicts of interest.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MyVotesPage,
});
