import { createFileRoute } from "@tanstack/react-router";
import { LiveMeeting } from "@/components/committee/LiveMeeting";
import { committeeMeetingQuery } from "@/components/committee/query";
import { committeeHead } from "@/components/committee/head";

export const Route = createFileRoute(
  "/_authenticated/manage_/committee/meetings_/$meetingId_/live",
)({
  staticData: { sitemap: false },
  loader: ({ context, params }) => {
    void context.queryClient
      .ensureQueryData(committeeMeetingQuery(params.meetingId))
      .catch(() => {});
  },
  head: () =>
    committeeHead(
      "Live meeting",
      "Run a committee session: agenda items, attendance, recusals, votes, decisions and the item timer.",
    ),
  component: function LiveRoute() {
    const { meetingId } = Route.useParams();
    return <LiveMeeting id={meetingId} />;
  },
});
