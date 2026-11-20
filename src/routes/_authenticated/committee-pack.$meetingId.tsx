import { createFileRoute } from "@tanstack/react-router";
import { guardFeatureRoute } from "@/lib/feature-provider";
import { PrePackPage } from "@/components/committee/PrePackPage";
import { committeePackQuery } from "@/components/committee/query";
import { CommitteeError, CommitteeLoading } from "@/components/committee/CommitteeLayout";
import { committeeHead } from "@/components/committee/head";

// Committee managers and linked members only: the database authorizes and shapes the pack.
export const Route = createFileRoute("/_authenticated/committee-pack/$meetingId")({
  staticData: { sitemap: false },
  beforeLoad: () => guardFeatureRoute("governance_committee"),
  loader: ({ context, params }) => {
    void context.queryClient.ensureQueryData(committeePackQuery(params.meetingId)).catch(() => {});
  },
  pendingMs: 0,
  pendingComponent: CommitteeLoading,
  errorComponent: CommitteeError,
  head: () =>
    committeeHead(
      "Pre-read pack",
      "Agenda, proposals, current rings, assessments and earlier decisions for a committee meeting.",
    ),
  component: function PackRoute() {
    const { meetingId } = Route.useParams();
    return <PrePackPage id={meetingId} />;
  },
});
