import { installStaleChunkNotice } from "@/lib/stale-chunk";
// Must stay first: older browsers lack ByteLengthQueuingStrategy, which the
// server-function transport constructs at module load.
import "./lib/streams-polyfill";
import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { getGlobalStartContext } from "@tanstack/react-start";

export const getRouter = () => {
  installStaleChunkNotice();
  const queryClient = new QueryClient();
  const requestContext: unknown = getGlobalStartContext();
  const nonce =
    requestContext &&
    typeof requestContext === "object" &&
    "nonce" in requestContext &&
    typeof requestContext.nonce === "string"
      ? requestContext.nonce
      : undefined;

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    ssr: nonce ? { nonce } : {},
  });

  // The router fetches a page's code only after every beforeLoad guard has finished, so /requests
  // waited for the session check and the feature check before its code even started downloading.
  // Start the matched routes' code when navigation begins instead. Guards still decide whether the
  // page renders; a failed download is retried (and reported) by the router's own load.
  if (typeof window !== "undefined") {
    router.subscribe("onBeforeLoad", ({ toLocation }) => {
      for (const route of router.getMatchedRoutes(toLocation.pathname)[0]) {
        void Promise.resolve(router.loadRouteChunk(route)).catch(() => undefined);
      }
    });
  }

  return router;
};
