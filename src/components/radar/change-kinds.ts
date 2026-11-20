import type { IndicatorKind } from "@/lib/radar-indicators";

/** Change markers already announced through status text, so labels and tooltips skip them. */
export const CHANGE_KINDS = new Set<IndicatorKind>(["new", "moved-in", "moved-out"]);
