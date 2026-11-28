/**
 * Page layout choices as one file (Settings › Appearance › Page layouts): export what is chosen,
 * import it on another site or later, or reset one area to today's defaults. Import only fills
 * the draft; nothing is saved until the admin presses Save, and every value is validated.
 */
import { parseGovcomLayout, parseTechPageLayout } from "./page-layouts";
import { DEFAULT_GOVCOM_PARTS, parseGovcomParts } from "./govcom-parts";
import { DEFAULT_REQUESTS_LAYOUT, parseRequestsLayout } from "./requests-layout";
import { DEFAULT_REPORTS_VIEWS, parseReportsViews } from "./reports-views";
import type { SiteLook } from "./site-look";

export const LAYOUT_BUNDLE_KIND = "tech-radar-page-layouts";
export const LAYOUT_BUNDLE_VERSION = 1;
/** Imports larger than this are refused before parsing. */
export const LAYOUT_BUNDLE_MAX_BYTES = 20_000;

type LayoutKeys =
  "techPageLayout" | "govcomLayout" | "requestsLayout" | "govcomParts" | "reportsViews";
export type LayoutChoices = Pick<SiteLook, LayoutKeys>;
export type LayoutArea = "pages" | "requests" | "govcom" | "reports";

export function exportLayouts(look: LayoutChoices): string {
  return JSON.stringify(
    {
      kind: LAYOUT_BUNDLE_KIND,
      version: LAYOUT_BUNDLE_VERSION,
      techPageLayout: look.techPageLayout,
      govcomLayout: look.govcomLayout,
      requestsLayout: look.requestsLayout,
      govcomParts: look.govcomParts,
      reportsViews: look.reportsViews,
    },
    null,
    2,
  );
}

/**
 * Validated choices from an exported file, or an error. Areas missing from the file are left
 * out (so they keep the current draft); unknown values inside an area fall back to defaults.
 */
export function importLayouts(
  text: string,
): { ok: true; choices: Partial<LayoutChoices> } | { ok: false; error: string } {
  if (text.length > LAYOUT_BUNDLE_MAX_BYTES) return { ok: false, error: "The file is too large." };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: "The file is not valid JSON." };
  }
  const o = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  if (!o || o["kind"] !== LAYOUT_BUNDLE_KIND)
    return { ok: false, error: "This is not a page layouts file from this app." };
  if (o["version"] !== LAYOUT_BUNDLE_VERSION)
    return { ok: false, error: "This page layouts file is from a different version." };
  const out: Partial<LayoutChoices> = {};
  if ("techPageLayout" in o) out.techPageLayout = parseTechPageLayout(o["techPageLayout"]);
  if ("govcomLayout" in o) out.govcomLayout = parseGovcomLayout(o["govcomLayout"]);
  if ("requestsLayout" in o) out.requestsLayout = parseRequestsLayout(o["requestsLayout"]);
  if ("govcomParts" in o) out.govcomParts = parseGovcomParts(o["govcomParts"]);
  if ("reportsViews" in o) out.reportsViews = parseReportsViews(o["reportsViews"]);
  if (!Object.keys(out).length) return { ok: false, error: "The file has no page layout choices." };
  return { ok: true, choices: out };
}

/** Today's defaults for one area. */
export function defaultsFor(area: LayoutArea): Partial<LayoutChoices> {
  if (area === "pages") return { techPageLayout: "classic", govcomLayout: "classic" };
  if (area === "requests") return { requestsLayout: { ...DEFAULT_REQUESTS_LAYOUT } };
  if (area === "govcom") return { govcomParts: { ...DEFAULT_GOVCOM_PARTS } };
  return { reportsViews: { ...DEFAULT_REPORTS_VIEWS } };
}
