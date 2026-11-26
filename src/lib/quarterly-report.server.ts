import type { SupabaseClient } from "@supabase/supabase-js";
import type { RadarItem } from "./radar-types";
import {
  buildQuarterlyReport,
  reportPeriod,
  type ChangeEventRow,
  type DecisionRow,
  type QuarterlyReport,
  type StewardshipRow,
} from "./quarterly-report";

/**
 * Loads one quarter's facts with the given client: the caller's own session (RLS applies, role
 * holders only) for on-demand reports, the service role for the scheduled job. The radar items and
 * the decisions are what the executive briefing reads; the change log and stewardship add new,
 * retired and risk facts. Optional sources degrade to empty instead of failing the report.
 */
export async function loadQuarterlyReport(
  db: SupabaseClient,
  period: string,
  now: Date = new Date(),
): Promise<QuarterlyReport> {
  const { since, until } = reportPeriod(period);
  const [itemsRes, cfgRes, stewardship, eventsRes, decisionsRes] = await Promise.all([
    db.from("radar_items").select("id,data"),
    db.rpc("radar_config_public"),
    loadStewardship(db),
    db
      .from("radar_change_events")
      .select("item_id,operation,created_at,before,after")
      .in("operation", ["create", "delete"])
      .gte("created_at", `${since}T00:00:00Z`)
      .lt("created_at", `${until}T00:00:00Z`)
      .order("created_at")
      .range(0, 4999),
    db.rpc("gov_public_decisions", {}),
  ]);
  if (itemsRes.error) throw new Error("The radar could not be loaded.");
  const cfg = (Array.isArray(cfgRes.data) ? cfgRes.data : []) as { key: string; value: unknown }[];
  const cats = cfg.find((r) => r.key === "categories")?.value;
  const items = ((itemsRes.data ?? []) as { id: string; data: RadarItem | null }[])
    .map((r) => (r.data ? { ...r.data, id: r.data.id ?? r.id } : null))
    .filter((i): i is RadarItem => !!i && typeof i.name === "string");
  return buildQuarterlyReport({
    period,
    items,
    categories: Array.isArray(cats) ? (cats as { id: string; name: string }[]) : [],
    stewardship,
    changeEvents: eventsRes.error ? [] : ((eventsRes.data ?? []) as ChangeEventRow[]),
    decisions:
      !decisionsRes.error && Array.isArray(decisionsRes.data)
        ? (decisionsRes.data as DecisionRow[])
        : [],
    now,
  });
}

async function loadStewardship(db: SupabaseClient): Promise<StewardshipRow[]> {
  const rows: StewardshipRow[] = [];
  for (let offset = 0; offset < 20_000; offset += 1000) {
    const { data, error } = await db
      .from("technology_stewardship")
      .select("item_id,owner_team,owner_user_id,dependencies,relations")
      .order("item_id")
      .range(offset, offset + 999);
    if (error) return rows;
    rows.push(...((data ?? []) as StewardshipRow[]));
    if (!data || data.length < 1000) break;
  }
  return rows;
}
