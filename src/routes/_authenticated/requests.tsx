import { guardFeatureRoute } from "@/lib/feature-provider";
import { createFileRoute } from "@tanstack/react-router";
import { Suspense } from "react";
import { TechnologyRequests, type RequestsTab } from "@/components/TechnologyRequests";
import { requestWorkspaceAccessQuery } from "@/lib/request-workspace-query";
import { requestsQueryOptions } from "@/lib/requests-query";
import {
  ACTIVITY_VIEWS,
  FILTER_STYLES,
  QUEUE_VIEWS,
  WIZARD_STEP_STYLES,
  type RequestsLayout,
} from "@/lib/requests-layout";

type LayoutPreview = Partial<Omit<RequestsLayout, "decisionLog">>;
const one = <T extends string>(list: readonly T[], v: unknown): T | undefined =>
  typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : undefined;

function layoutParams(search: Record<string, unknown>): LayoutPreview {
  const out: LayoutPreview = {};
  const queue = one(QUEUE_VIEWS, search["queue"]);
  const filters = one(FILTER_STYLES, search["filters"]);
  const activity = one(ACTIVITY_VIEWS, search["activity"]);
  const wizardSteps = one(WIZARD_STEP_STYLES, search["wizardSteps"]);
  if (queue) out.queue = queue;
  if (filters) out.filters = filters;
  if (activity) out.activity = activity;
  if (wizardSteps) out.wizardSteps = wizardSteps;
  return out;
}

function RequestsPage() {
  const { item, name, tab, queue, filters, activity, wizardSteps } = Route.useSearch();
  const params = { queue, filters, activity, wizardSteps };
  const preview = Object.values(params).some(Boolean) ? layoutParams(params) : undefined;
  return (
    <Suspense
      fallback={
        <div className="p-6 text-muted-foreground">
          <h1 className="sr-only">Requests</h1>
          <p role="status">
            <span aria-hidden="true">…</span>
            <span className="sr-only">Loading requests</span>
          </p>
        </div>
      }
    >
      <TechnologyRequests
        initialItem={item ?? ""}
        initialName={name ?? ""}
        initialTab={tab}
        layoutPreview={preview}
      />
    </Suspense>
  );
}
export const Route = createFileRoute("/_authenticated/requests")({
  staticData: {
    sitemap: false,
    feature: "requests",
    // Both reads are server functions that check the caller themselves.
    warm: (qc) => {
      void qc.prefetchQuery(requestWorkspaceAccessQuery);
      void qc.prefetchQuery(requestsQueryOptions(false));
    },
  },
  beforeLoad: () => guardFeatureRoute("requests"),
  validateSearch: (
    search: Record<string, unknown>,
  ): { item?: string; name?: string; tab?: RequestsTab } & LayoutPreview => ({
    // Optional, never defaulted to "": a default made the server answer every plain /requests load
    // with a redirect to /requests?item= (one more round trip before the page could start).
    ...(typeof search["item"] === "string" && search["item"] ? { item: search["item"] } : {}),
    ...(typeof search["name"] === "string" ? { name: search["name"].slice(0, 120) } : {}),
    ...(search["tab"] === "new" ||
    search["tab"] === "mine" ||
    search["tab"] === "review" ||
    search["tab"] === "overview"
      ? { tab: search["tab"] }
      : {}),
    // Appearance "Preview" links: show one layout without saving it.
    ...layoutParams(search),
  }),
  head: () => ({
    meta: [
      { title: "Requests — Tech Radar" },
      {
        name: "description",
        content:
          "Submit technology additions and ring changes, follow your requests and review them in one place.",
      },
      { property: "og:title", content: "Requests — Tech Radar" },
      {
        property: "og:description",
        content: "One place to submit, follow and review technology requests.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RequestsPage,
});
