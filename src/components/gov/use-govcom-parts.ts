import { useSearch } from "@tanstack/react-router";
import { useRadarStore } from "@/lib/radar-store";
import { parseGovcomParts, type GovcomParts } from "@/lib/govcom-parts";

/** Saved GovCom part views, with one `?view=part:value` preview override from Appearance. */
export function useGovcomParts(): GovcomParts {
  const { settings } = useRadarStore();
  const saved = parseGovcomParts(settings.govcomParts);
  const view = (useSearch({ strict: false }) as { view?: unknown }).view;
  if (typeof view !== "string" || !view.includes(":")) return saved;
  const [part, value] = view.split(":");
  return parseGovcomParts({ ...saved, [part as string]: value });
}
