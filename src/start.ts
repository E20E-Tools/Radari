// Must stay first: older browsers lack ByteLengthQueuingStrategy, which the
// server-function transport constructs at module load.
import "./lib/streams-polyfill";
import { createStart, createCsrfMiddleware, createMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";
import { featureRequestMiddleware } from "@/lib/features.middleware";
import { isStaleBuildError, reportStaleBuildSuspected } from "@/lib/version-check";

const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error(error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

// Start installs this automatically when src/start.ts is absent; defining the
// file opts out, so re-add it explicitly to keep server functions protected
// from cross-site requests.
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

// Client side: a failed server-function call asks the new-version notice to re-check
// /version.json — immediately for a clear stale-build signal (404 / unknown function), otherwise
// throttled, because an unknown function ID reaches the browser as a generic 500 page.
// The original error is rethrown unchanged.
const staleBuildMiddleware = createMiddleware({ type: "function" }).client(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    reportStaleBuildSuspected(isStaleBuildError(error));
    throw error;
  }
});

export const startInstance = createStart(() => ({
  functionMiddleware: [attachSupabaseAuth, staleBuildMiddleware],
  requestMiddleware: [errorMiddleware, csrfMiddleware, featureRequestMiddleware],
}));
