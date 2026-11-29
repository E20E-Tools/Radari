import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PageHeading } from "@/components/PageHeading";
import { ArchitectureAssistants } from "@/components/ai-tools/ArchitectureAssistants";
import { ARCHITECTURE_ASSISTANTS } from "@/lib/ai-architecture";
import { useFeatures } from "@/lib/feature-context";
import { guardFeatureRoute } from "@/lib/feature-provider";

export const Route = createFileRoute("/_authenticated/assistants")({
  staticData: { sitemap: false, feature: "ai" },
  validateSearch: (s) =>
    z.object({ request: z.string().max(300).optional().catch(undefined) }).parse(s),
  beforeLoad: () => guardFeatureRoute("ai"),
  head: () => ({
    meta: [
      { title: "Architecture assistants — Tech Radar" },
      {
        name: "description",
        content:
          "AI helpers for ADRs, ring moves, duplicates, requests, committee questions and owners.",
      },
    ],
  }),
  component: AssistantsPage,
});

/** AI architecture assistants; each card follows its own switch (all off until approved). */
function AssistantsPage() {
  const { request } = Route.useSearch();
  const { allowed, ready } = useFeatures();
  const any = ARCHITECTURE_ASSISTANTS.some((k) => allowed(k));
  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      {/* Visible title removed for a cleaner page (owner request); kept for screen readers. */}
      <PageHeading className="sr-only">Architecture assistants</PageHeading>
      <p className="max-w-3xl text-sm text-muted-foreground">
        AI helpers that draft and check architecture work. Every answer is a suggestion for you to
        review: nothing is saved or sent automatically, and each use counts toward your daily AI
        limit.
      </p>
      <div className="mt-6">
        {ready && !any ? (
          <p className="rounded-xl border border-dashed border-border bg-muted/30 p-4 text-sm text-muted-foreground">
            No architecture assistant is switched on. An admin can turn them on in Settings ›
            Features.
          </p>
        ) : (
          <ArchitectureAssistants request={request ?? ""} />
        )}
      </div>
    </div>
  );
}
