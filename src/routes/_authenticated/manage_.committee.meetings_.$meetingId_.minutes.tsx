import { createFileRoute } from "@tanstack/react-router";
import { MinutesPrintPage } from "@/components/committee/MinutesPrintPage";
import { committeeMeetingQuery } from "@/components/committee/query";
import { committeeHead } from "@/components/committee/head";

export const Route = createFileRoute(
  "/_authenticated/manage_/committee/meetings_/$meetingId_/minutes",
)({
  staticData: { sitemap: false },
  loader: ({ context, params }) => {
    void context.queryClient
      .ensureQueryData(committeeMeetingQuery(params.meetingId))
      .catch(() => {});
  },
  head: () =>
    committeeHead(
      "Minutes",
      "Printable bilingual minutes of a committee meeting (English and Arabic).",
    ),
  component: function MinutesRoute() {
    const { meetingId } = Route.useParams();
    return <MinutesPrintPage id={meetingId} />;
  },
});
