import { createFileRoute } from "@tanstack/react-router";
import { UnavailableContent } from "@/lib/feature-provider";
export const Route = createFileRoute("/unavailable")({
  staticData: { sitemap: false },
  validateSearch: (search: Record<string, unknown>) => ({
    f: typeof search["f"] === "string" ? search["f"] : "",
  }),
  head: () => ({
    meta: [
      { title: "Service unavailable — E20E Technology Radar" },
      { name: "description", content: "This Technology Radar service is currently unavailable." },
      { property: "og:title", content: "Service unavailable — E20E Technology Radar" },
      {
        property: "og:description",
        content: "This Technology Radar service is currently unavailable.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: UnavailablePage,
});
function UnavailablePage() {
  const { f } = Route.useSearch();
  return <UnavailableContent featureKey={f} />;
}
