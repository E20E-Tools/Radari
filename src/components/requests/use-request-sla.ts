import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useFeature } from "@/lib/feature-provider";
import { getRequestSla } from "@/lib/request-sla.functions";
import type { SlaTargets } from "@/lib/request-sla";

export const requestSlaQueryKey = ["request-sla"] as const;

/** Response-time targets, or null while the "Request response-time targets" service is off. */
export function useRequestSla(): SlaTargets | null {
  const on = useFeature("request_sla").allowed;
  const load = useServerFn(getRequestSla);
  const q = useQuery({
    queryKey: requestSlaQueryKey,
    queryFn: () => load(),
    enabled: on,
    staleTime: 5 * 60_000,
  });
  return on ? (q.data ?? null) : null;
}
