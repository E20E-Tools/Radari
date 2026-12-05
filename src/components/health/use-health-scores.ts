import { riyadhToday } from "@/lib/riyadh-date";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useFeatures } from "@/lib/feature-provider";
import { healthInputFor, healthScore, type HealthScore } from "@/lib/health-score";
import type { RadarItem } from "@/lib/radar-types";
import { useStewardshipAll } from "@/components/use-stewardship-all";

/** Teams per technology from recorded team usage (only when that service is on). */
function useUsageTeamCounts(enabled: boolean) {
  return useQuery({
    queryKey: ["health-score-team-usage"],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("team_usage").select("item_id,team_id");
      if (error) throw error;
      const teams = new Map<string, Set<string>>();
      for (const r of (data ?? []) as { item_id: string; team_id: string }[])
        (teams.get(r.item_id) ?? teams.set(r.item_id, new Set()).get(r.item_id)!).add(r.team_id);
      return new Map([...teams].map(([id, s]) => [id, s.size]));
    },
  });
}

/**
 * Derived health scores for the given technologies, keyed by id. Nothing is stored: the score
 * is recomputed from the item, the stewardship owner and recorded team usage each time.
 * Null while the extra data is loading so a partial score is never shown as final.
 */
export function useHealthScores(items: readonly RadarItem[]): Map<string, HealthScore> | null {
  const { user } = useAuth();
  const { allowed } = useFeatures();
  const on = !!user && allowed("health_score");
  const usageOn = on && allowed("team_usage");
  const stew = useStewardshipAll(on);
  const usage = useUsageTeamCounts(usageOn);
  const today = riyadhToday();
  return useMemo(() => {
    if (!on || stew.isPending || (usageOn && usage.isPending)) return null;
    const owners = new Map(
      ((stew.data ?? []) as { item_id: string; owner_team?: string; owner_user_id?: string }[]).map(
        (s) => [s.item_id, !!(s.owner_team ?? "").trim() || !!s.owner_user_id],
      ),
    );
    const counts = usageOn && usage.data ? usage.data : null;
    return new Map(
      items.map((item) => [
        item.id,
        healthScore(
          healthInputFor(item, {
            stewardOwner: owners.get(item.id) ?? false,
            usageTeams: counts ? (counts.get(item.id) ?? 0) : undefined,
            // End-of-support dates are not recorded yet; the factor is shown as not counted.
            endOfSupport: null,
          }),
          today,
        ),
      ]),
    );
  }, [on, usageOn, stew.isPending, stew.data, usage.isPending, usage.data, items, today]);
}
