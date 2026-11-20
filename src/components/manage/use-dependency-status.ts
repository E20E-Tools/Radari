import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getDependencySummary } from "@/lib/dependency-monitoring.functions";

/** Last dependency scan for admins (same admin + feature checks as its page). */
export function useDependencyStatus(enabled: boolean) {
  const fetch = useServerFn(getDependencySummary);
  return useQuery({
    queryKey: ["manage", "dependency-summary"],
    queryFn: () => fetch(),
    enabled,
    staleTime: 5 * 60_000,
    retry: false,
  });
}
