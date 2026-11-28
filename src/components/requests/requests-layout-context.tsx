import type { ReactNode } from "react";
import { useRadarStore } from "@/lib/radar-store";
import {
  parseRequestsLayout,
  previewRequestsLayout,
  type RequestsLayout,
} from "@/lib/requests-layout";
import { RequestsLayoutContext } from "./use-requests-layout";

/** Saved requests layout, with `?queue=…&filters=…` preview overrides from Appearance. */
export function RequestsLayoutProvider({
  preview,
  children,
}: {
  preview?: Partial<Record<keyof RequestsLayout, unknown>> | undefined;
  children: ReactNode;
}) {
  const { settings } = useRadarStore();
  const saved = parseRequestsLayout(settings.requestsLayout);
  return (
    <RequestsLayoutContext.Provider value={preview ? previewRequestsLayout(saved, preview) : saved}>
      {children}
    </RequestsLayoutContext.Provider>
  );
}
