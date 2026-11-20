import type { QuadrantId, RingId } from "@/lib/radar-types";

export interface FilterState {
  quadrant: "all" | QuadrantId;
  ring: "all" | RingId;
}

export const EMPTY_FILTERS: FilterState = { quadrant: "all", ring: "all" };
