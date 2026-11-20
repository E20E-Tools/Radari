import { guardFeatureRoute } from "@/lib/feature-provider";
import { createFileRoute } from "@tanstack/react-router";
import { Suspense } from "react";
import { TechnologyRequests, type RequestsTab } from "@/components/TechnologyRequests";

function RequestsPage() {
  const { item, name, tab } = Route.useSearch();
  return (
    <Suspense
      fallback={
        <p role="status" className="p-6 text-muted-foreground">
          …
        </p>
      }
    >
      <TechnologyRequests initialItem={item} initialName={name ?? ""} initialTab={tab} />
    </Suspense>
  );
}
export const Route = createFileRoute("/_authenticated/requests")({
  staticData: { sitemap: false },
  beforeLoad: () => guardFeatureRoute("requests"),
  validateSearch: (
    search: Record<string, unknown>,
  ): { item: string; name?: string; tab?: RequestsTab } => ({
    item: typeof search["item"] === "string" ? search["item"] : "",
    ...(typeof search["name"] === "string" ? { name: search["name"].slice(0, 120) } : {}),
    ...(search["tab"] === "new" ||
    search["tab"] === "mine" ||
    search["tab"] === "review" ||
    search["tab"] === "overview"
      ? { tab: search["tab"] }
      : {}),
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
