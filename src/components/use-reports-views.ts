import { useSearch } from "@tanstack/react-router";
import { useRadarStore } from "@/lib/radar-store";
import { parseReportsViews, type ReportsViews } from "@/lib/reports-views";

/** The `?rview=part:value` preview from Settings › Appearance, if any (not saved). */
export function useReportViewPreview(): [string, string] | null {
  const view = (useSearch({ strict: false }) as { rview?: unknown }).rview;
  if (typeof view !== "string" || !view.includes(":")) return null;
  const [part, value] = view.split(":");
  return part && value ? [part, value] : null;
}

/** Saved report views with the preview applied on top. */
export function useReportsViews(): ReportsViews {
  const { settings } = useRadarStore();
  const preview = useReportViewPreview();
  const saved = parseReportsViews(settings.reportsViews);
  return preview ? parseReportsViews({ ...saved, [preview[0]]: preview[1] }) : saved;
}
