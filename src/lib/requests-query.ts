import { listTechnologyRequests } from "@/lib/technology-requests.functions";

export const requestsQueryOptions = (review: boolean) => ({
  queryKey: ["technology-requests", review],
  queryFn: () => listTechnologyRequests({ data: { review } }),
  refetchInterval: 15000,
});
