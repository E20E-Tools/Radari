import { createFileRoute } from "@tanstack/react-router";
import { guardFeatureRoute } from "@/lib/feature-provider";
import {
  CommitteeError,
  CommitteeLayout,
  CommitteeLoading,
} from "@/components/committee/CommitteeLayout";
import { committeeHomeQuery } from "@/components/committee/query";
import { committeeHead } from "@/components/committee/head";

// Open to admins and committee managers; every server/database call re-checks the capability.
export const Route = createFileRoute("/_authenticated/manage_/committee")({
  staticData: { sitemap: false },
  beforeLoad: () => guardFeatureRoute("governance_committee"),
  loader: ({ context }) => {
    void context.queryClient.ensureQueryData(committeeHomeQuery()).catch(() => {});
  },
  pendingMs: 0,
  pendingComponent: CommitteeLoading,
  errorComponent: CommitteeError,
  head: () =>
    committeeHead(
      "Overview",
      "What needs a decision, the next meeting and overdue follow-ups for the technology governance committee.",
    ),
  component: CommitteeLayout,
});
