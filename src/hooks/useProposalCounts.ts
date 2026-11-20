import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { groupProposals } from "@/lib/proposals";
import type { TechnologyRequest } from "@/lib/technology-requests";

export function useProposals() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["proposals", user?.id],
    enabled: Boolean(user),
    refetchInterval: 15000,
    queryFn: async () => {
      // All three reads use the signed-in client and existing participant RLS;
      // can_access_request protects assignment and decision visibility.
      const [requests, assignments, decisions] = await Promise.all([
        supabase.from("technology_requests").select("*").in("status", ["pending", "needs_info"]),
        supabase.from("request_assignments").select("request_id,stage,reviewer_id"),
        supabase
          .from("request_decisions")
          .select("request_id,stage,round,actor_id,action")
          .eq("actor_id", user!.id),
      ]);
      for (const result of [requests, assignments, decisions]) if (result.error) throw result.error;
      return groupProposals(
        (requests.data ?? []) as unknown as TechnologyRequest[],
        assignments.data ?? [],
        decisions.data ?? [],
        user!.id,
      );
    },
  });
}

export function useProposalCounts(): { mine: number; overdue: number } {
  const { data } = useProposals();
  return { mine: data?.mine.length ?? 0, overdue: data?.overdue.length ?? 0 };
}
