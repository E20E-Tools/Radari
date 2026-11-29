import { listTechnologyRequests } from "@/lib/technology-requests.functions";

export const requestsQueryOptions = (review: boolean) => ({
  queryKey: ["technology-requests", review],
  queryFn: () => listTechnologyRequests({ data: { review } }),
  refetchInterval: 15000,
  // A list started early by the route (staticData.warm) is used as is instead of fetched twice.
  staleTime: 5000,
});
