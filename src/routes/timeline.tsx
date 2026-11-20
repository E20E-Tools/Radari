import { guardFeatureRoute } from "@/lib/feature-provider";
import { createFileRoute } from "@tanstack/react-router";
import { AnalyzePage } from "@/components/analyze/AnalyzePage";
import { TimelineView } from "@/components/TimelineView";
import { PrintPdfButton } from "@/components/PrintPdfButton";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/timeline")({
  staticData: { sitemap: true },
  beforeLoad: () => guardFeatureRoute("timeline"),
  head: () => ({
    meta: [
      { title: "Radar Timeline — Tech Radar" },
      {
        name: "description",
        content:
          "How the radar changed over time: quadrant counts and technologies entering or leaving.",
      },
      { property: "og:title", content: "Radar Timeline — Tech Radar" },
      {
        property: "og:description",
        content: "Quadrant counts over time and every technology that entered or left the radar.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TimelinePage,
});

function TimelinePage() {
  const { tx } = useI18n();
  return (
    <AnalyzePage
      path="/timeline"
      title={tx("Over time")}
      description={tx("Active technologies per quadrant, and every entry, exit and move.")}
      width="max-w-6xl"
      actions={<PrintPdfButton title={tx("Radar over time")} />}
    >
      <TimelineView />
    </AnalyzePage>
  );
}
