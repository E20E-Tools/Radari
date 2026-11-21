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

  return router;
};
