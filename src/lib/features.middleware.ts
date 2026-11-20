import { createMiddleware } from "@tanstack/react-start";
import { checkFeatureRequest } from "./feature-request-check";

export const featureRequestMiddleware = createMiddleware().server(async ({ request, next }) => {
  const path = new URL(request.url).pathname;
  const { getFeatureState, requestFeatureRole } = await import("./features.server");
  const response = await checkFeatureRequest(path, getFeatureState, () =>
    requestFeatureRole(request),
  );
  return response ?? next();
});
