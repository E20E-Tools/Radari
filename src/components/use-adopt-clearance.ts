import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getAdoptClearance } from "@/lib/adopt-clearance.functions";

export const adoptClearanceKey = (t: { itemId?: string; requestId?: string }) =>
  ["adopt-clearance", t.itemId ?? "", t.requestId ?? ""] as const;

/** Read the clearance for a technology or a request (shared by the panel and approve buttons). */
export function useAdoptClearance(t: { itemId?: string; requestId?: string }, enabled = true) {
  const load = useServerFn(getAdoptClearance);
  return useQuery({
    queryKey: adoptClearanceKey(t),
    queryFn: () => load({ data: t }),
    enabled,
    staleTime: 30_000,
  });
}
