import { isFeatureAllowed, type FeatureFlags, type FeatureRole } from "./features";

export const TOUR_KEY = "e20e-radar-tour-v1";
export const TOUR_REPLAY_EVENT = "e20e-radar-tour-replay";
export interface TourStep {
  id: string;
  title: string;
  text: string;
  target?: string;
}
export function radarTourSteps(role: FeatureRole, flags: FeatureFlags): TourStep[] {
  const tr = (text: string) => text;
  const steps: TourStep[] = [
    {
      id: "welcome",
      title: tr("Your technology decision map"),
      text: tr(
        "Check the radar before choosing a technology. Its recommendations capture reviewed decisions, not automatic approvals.",
      ),
    },
    {
      id: "quadrants",
      title: tr("Find your area"),
      text: tr(
        "Quadrants group technologies by area. Select a quadrant to focus on its technologies.",
      ),
      target: '[data-tour="filters"]',
    },
    {
      id: "rings",
      title: tr("Read the recommendation"),
      text: tr(
        "Adopt: preferred where appropriate. Trial: evaluate in a bounded trial. Assess: investigate first. Hold: avoid new adoption; existing use is not an instruction to remove it.",
      ),
      target: '[data-tour="legend"]',
    },
    {
      id: "details",
      title: tr("Read a technology’s decision"),
      text: tr(
        "Select a blip with a click, Enter or Space to read its guidance, owner and decision history.",
      ),
      target: '[data-tour="radar"]',
    },
  ];
  if (
    isFeatureAllowed("technologies_list", flags, role) ||
    isFeatureAllowed("search_palette", flags, role)
  )
    steps.push({
      id: "search",
      title: tr("Look before you request"),
      text: tr("Search by technology name, or open Technologies to compare the current guidance."),
      target: '[data-tour="filters"]',
    });
  if (role !== "guest" && role !== "signed_in") {
    const assistant = isFeatureAllowed("ai_assistant", flags, role);
    const requests = isFeatureAllowed("requests", flags, role);
    if (assistant || requests)
      steps.push({
        id: "next",
        title: tr("Make a governed decision"),
        text: [
          assistant ? tr("Ask Archy for optional guidance; AI is not an approval.") : "",
          requests
            ? tr(
                "Use Requests → New request to propose a justified change. An authorized reviewer records the outcome.",
              )
            : "",
        ]
          .filter(Boolean)
          .join(" "),
      });
  }
  return steps;
}
