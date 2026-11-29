import { getRequestWorkspaceAccess } from "@/lib/request-workspace.functions";

/** Shared by the Requests page and the route's early start (`staticData.warm`): one cache entry. */
export const requestWorkspaceAccessQuery = {
  queryKey: ["request-workspace-access"],
  queryFn: () => getRequestWorkspaceAccess(),
  retry: false,
  staleTime: 30_000,
} as const;
