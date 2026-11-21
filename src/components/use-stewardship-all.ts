import { useQuery } from "@tanstack/react-query";
import { loadStewardship } from "@/lib/relation-data";

/** All stewardship rows (owner, relations); signed-in staff only, cached for a few minutes. */
export function useStewardshipAll(enabled: boolean) {
  return useQuery({
    queryKey: ["stewardship-relations"],
    queryFn: loadStewardship,
    enabled,
    staleTime: 5 * 60_000,
  });
}
