import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { AI_LIMITS } from "@/lib/limits";
import { normalizeItem, type AssistantItem } from "./assistant-context";
import { attachFacts, type FactSources } from "./assistant-facts";
import { readAll } from "./read-all";

/**
 * Loads the technologies the asking user may see, with their page-visible facts.
 * Every read uses the caller's own client: row-level security and feature gates decide what is
 * returned, so the assistant can never reveal more than the user could open on the site.
 * Optional sources (stewardship, history, assessments) fail soft to "not available".
 * Returns null only when not even the public radar could be read.
 */
export async function loadAssistantItems(
  supabase: SupabaseClient<Database>,
  today: string,
): Promise<AssistantItem[] | null> {
  const limit = AI_LIMITS.maxContextItems;
  const full = await supabase.from("radar_items").select("id, data, updated_at").limit(limit);
  let rows: { id: string; data: unknown; updated_at: string | null }[] | null =
    !full.error && Array.isArray(full.data) && full.data.length ? full.data : null;
  if (!rows) {
    const pub = await supabase
      .from("radar_items_public")
      .select("id, data, updated_at")
      .limit(limit);
    if (pub.error) return null;
    rows = Array.isArray(pub.data) ? pub.data : [];
  }

  const [stewardship, dates, events, assessments] = await Promise.all([
    supabase
      .from("technology_stewardship")
      .select(
        "item_id, owner_team, criticality, next_review, last_reviewed, plan_kind, sunset_date",
      )
      .limit(limit),
    supabase.rpc("radar_item_status_dates"),
    readAll(
      (from, to) =>
        supabase
          .from("radar_change_events")
          .select(
            "item_id, created_at, operation, reason, source, from_ring:before->>ring, to_ring:after->>ring",
          )
          .order("id", { ascending: false })
          .range(from, to),
      2000,
    ),
    supabase
      .from("tech_assessments")
      .select("item_id, weighted_score, status, updated_at")
      .eq("status", "approved")
      .order("updated_at", { ascending: false })
      .limit(limit),
  ]);

  const byItem = <T extends { item_id: string }>(list: T[] | null | undefined) => {
    const map = new Map<string, T>();
    // Anything other than a list of rows (denied, missing, unexpected) counts as "not available".
    for (const row of Array.isArray(list) ? list : [])
      if (row && typeof row.item_id === "string" && !map.has(row.item_id))
        map.set(row.item_id, row);
    return map;
  };
  const stew = byItem(stewardship.error ? null : stewardship.data);
  const date = byItem(dates.error ? null : dates.data);
  const change = byItem(events.error ? null : (events.data as unknown as ChangeRow[] | null));
  const assess = byItem(assessments.error ? null : assessments.data);

  const items: AssistantItem[] = [];
  for (const row of rows) {
    const item = normalizeItem(row.id, row.data as never);
    if (!item) continue;
    const c = change.get(row.id);
    const sources: FactSources = {
      updatedAt: row.updated_at,
      stewardship: stew.get(row.id) ?? null,
      dates: date.get(row.id) ?? null,
      lastChange: c
        ? {
            created_at: c.created_at,
            operation: c.operation,
            before: { ring: c.from_ring },
            after: { ring: c.to_ring },
            reason: c.reason,
            source: c.source,
          }
        : null,
      assessment: assess.get(row.id) ?? null,
    };
    items.push(attachFacts(item, row.data, sources, today));
  }
  return items;
}

interface ChangeRow {
  item_id: string;
  created_at: string;
  operation: string;
  reason: string | null;
  source: string | null;
  from_ring: string | null;
  to_ring: string | null;
}
