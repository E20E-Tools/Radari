import { createContext, useContext } from "react";
import { useRadarStore } from "@/lib/radar-store";
import { parseRequestsLayout, type RequestsLayout } from "@/lib/requests-layout";

/** Set by RequestsLayoutProvider (requests centre, with Appearance preview overrides). */
export const RequestsLayoutContext = createContext<RequestsLayout | null>(null);

/** The layout in force: the provider's (requests centre) or the saved one (request page). */
export function useRequestsLayout(): RequestsLayout {
  const fromProvider = useContext(RequestsLayoutContext);
  const { settings } = useRadarStore();
  return fromProvider ?? parseRequestsLayout(settings.requestsLayout);
}
