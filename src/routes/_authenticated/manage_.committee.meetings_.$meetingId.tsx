import { createFileRoute } from "@tanstack/react-router";
import { MeetingWorkspace } from "@/components/committee/MeetingWorkspace";
import { committeeMeetingQuery } from "@/components/committee/query";
import { committeeHead } from "@/components/committee/head";

export const Route = createFileRoute("/_authenticated/manage_/committee/meetings_/$meetingId")({
  staticData: { sitemap: false },
  loader: ({ context, params }) => {
    void context.queryClient
      .ensureQueryData(committeeMeetingQuery(params.meetingId))
      .catch(() => {});
  },
  head: () =>
    committeeHead(
      "Meeting",
      "Committee meeting workspace: agenda, attendance, decisions, follow-ups and minutes.",
    ),
  component: function MeetingRoute() {
    const { meetingId } = Route.useParams();
    return <MeetingWorkspace id={meetingId} />;
  },
});
