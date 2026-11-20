import { queryOptions } from "@tanstack/react-query";
import { listAiSuggestions } from "./ai-suggest.functions";

/** Account-scoped, short-lived private cache; the server still checks every read. */
export const aiSuggestQuery = (userId: string) =>
  queryOptions({
    queryKey: ["ai-suggest", userId],
    queryFn: () => listAiSuggestions(),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnMount: false,
  });
