import {
  GOVCOM_LAYOUTS,
  TECH_PAGE_LAYOUTS,
  type GovcomLayout,
  type TechPageLayout,
} from "./page-layouts";

/**
 * `?layout=<id>` previews a page layout in this tab only (Settings › Appearance › Page layouts
 * opens these links). It changes nothing saved and is ignored when the id is not a known layout.
 */
export function previewTechLayout(search: unknown): TechPageLayout | null {
  const v =
    search && typeof search === "object" ? (search as Record<string, unknown>)["layout"] : null;
  return TECH_PAGE_LAYOUTS.includes(v as TechPageLayout) ? (v as TechPageLayout) : null;
}
export function previewGovcomLayout(search: unknown): GovcomLayout | null {
  const v =
    search && typeof search === "object" ? (search as Record<string, unknown>)["layout"] : null;
  return GOVCOM_LAYOUTS.includes(v as GovcomLayout) ? (v as GovcomLayout) : null;
}
