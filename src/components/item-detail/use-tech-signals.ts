import { useAuth } from "@/lib/auth";
import { usedBy } from "@/lib/relations";
import type { RadarItem } from "@/lib/radar-types";
import { completeness, riskScore, type RiskScore } from "@/lib/tech-quality";
import { useStewardshipAll } from "@/components/use-stewardship-all";

export interface TechSignals {
  risk: RiskScore;
  /** Share of the record that is filled in (0–100) and what is missing. */
  data: { percent: number; missing: string[] };
  /** Technologies that depend on this one. */
  dependents: number;
}

/**
 * Risk, completeness and dependents for signed-in people (same rules as the health card).
 * Null while loading or when signed out: layouts then show nothing rather than a guess.
 */
export function useTechSignals(item: RadarItem | null | undefined): TechSignals | null {
  const { user } = useAuth();
  const stew = useStewardshipAll(!!user);
  if (!item || !user || !stew.data) return null;
  const row = stew.data.find((s) => s.item_id === item.id) as
    { owner_team?: string; owner_user_id?: string | null } | undefined;
  const ownerless =
    !(row?.owner_team ?? "").trim() && !(item.techChampion ?? "").trim() && !row?.owner_user_id;
  const dependents = new Set(usedBy(item.id, stew.data).map((d) => d.source)).size;
  return { risk: riskScore(item, { ownerless, dependents }), data: completeness(item), dependents };
}
