import { typedRpc } from "./typed-rpc";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { RelationRow } from "./relations";
export const relationClient = supabase as unknown as SupabaseClient;
export async function loadStewardship(): Promise<(RelationRow & Record<string, unknown>)[]> {
  const rows: (RelationRow & Record<string, unknown>)[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await relationClient
      .from("technology_stewardship")
      .select("*")
      .order("item_id")
      .range(offset, offset + 999);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) return rows;
  }
}

/**
 * Relationship lines visible to everyone (staged `radar_relations_public`: source/target/type
 * only, both technologies on the public radar). Returns null while that function is not
 * installed or the read fails, so callers can fall back without implying it is active.
 */
export async function loadPublicRelations(): Promise<
  { source: string; target: string; type: string }[] | null
> {
  const { data, error } = await typedRpc(relationClient, "radar_relations_public");
  if (error || !Array.isArray(data)) return null;
  return data as { source: string; target: string; type: string }[];
}
