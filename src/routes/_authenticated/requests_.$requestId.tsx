import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { guardFeatureRoute } from "@/lib/feature-provider";
import { useAuth } from "@/lib/auth";
import { requestsQueryOptions } from "@/lib/requests-query";
import { AnalyzeSkeleton, EmptyState, ErrorState } from "@/components/analyze/AnalyzePage";
import { RequestDetail } from "@/components/requests/RequestDetail";
import { useI18n } from "@/lib/i18n";

function RequestPage() {
  const { requestId } = Route.useParams();
  const { isAdmin, canEdit } = useAuth();
  const { tx } = useI18n();
  // Editors (incl. Cybersecurity approvers who must clear Adopt requests) may read every request
  // under the database rules; others see only their own.
  const q = useQuery(requestsQueryOptions(isAdmin || canEdit));
  const r = q.data?.find((x) => x.id === requestId);
  return (
    <div className="mx-auto max-w-6xl space-y-4 px-4 py-6 sm:px-6">
      <Link
        to="/requests"
        search={{}}
        className="inline-flex min-h-9 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> {tx("All requests")}
      </Link>
      {q.isError ? (
        <ErrorState message={tx("Could not load this request.")} onRetry={() => void q.refetch()} />
      ) : q.isPending ? (
        <AnalyzeSkeleton label={tx("Loading request…")} />
      ) : r ? (
        <RequestDetail request={r} existing={q.data ?? []} asPage />
      ) : (
        <EmptyState
          title={tx("Request not found")}
          body={tx("It may have been removed, or you don't have access to it.")}
        />
      )}
    </div>
  );
}

export const Route = createFileRoute("/_authenticated/requests_/$requestId")({
  staticData: { sitemap: false, feature: "requests" },
  beforeLoad: () => guardFeatureRoute("requests"),
  head: () => ({
    meta: [
      { title: "Request — Tech Radar" },
      {
        name: "description",
        content: "Timeline, conversation, files and decision for one technology request.",
      },
      { property: "og:title", content: "Request — Tech Radar" },
      {
        property: "og:description",
        content: "Follow one technology request from submission to the radar.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: RequestPage,
});
