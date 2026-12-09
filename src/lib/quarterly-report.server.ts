import type { SupabaseClient } from "@supabase/supabase-js";
import type { RadarItem } from "./radar-types";
import {
  buildQuarterlyReport,
  reportPeriod,
  type ChangeEventRow,
  type DecisionRow,
  type StewardshipRow,
} from "./quarterly-report";

type Result = { data: unknown; error: unknown };

function rows<T>(source: string, result: Result): T[] {
  if (result.error || !Array.isArray(result.data))
    throw new Error(`Cannot generate report: ${source} unavailable.`);
  return result.data as T[];
}

export async function reportPages<T>(
  source: string,
  read: (start: number, end: number) => PromiseLike<Result>,
): Promise<T[]> {
  const all: T[] = [];
  for (;;) {
    const page = rows<T>(source, await read(all.length, all.length + 499));
    if (!page.length) return all;
    all.push(...page);
  }
}

// Each change stores OLD.data, including null for inserts and reinsertions.
// The first change after the cutoff carries the state immediately before it.
export function quarterEndItems(current: RadarItem[], later: ChangeEventRow[]): RadarItem[] {
  const items = new Map(current.map((i) => [i.id, i]));
  const seen = new Set<string>();
  for (const event of later) {
    if (seen.has(event.item_id)) continue;
    seen.add(event.item_id);
    if (event.before === null) items.delete(event.item_id);
    else {
      const item = event.before as RadarItem | undefined;
      if (!item || typeof item.name !== "string" || !item.ring)
        throw new Error("Cannot reconstruct the quarter: incomplete technology history.");
      items.set(event.item_id, { ...item, id: event.item_id });
    }
  }
  return [...items.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export async function loadQuarterlyReport(
  db: SupabaseClient,
  period: string,
  now = new Date(),
  scheduled = false,
) {
  const { since, until } = reportPeriod(period);
  const closed = until <= now.toISOString().slice(0, 10);
  const start = since + "T00:00:00Z",
    end = until + "T00:00:00Z";
  const items = await reportPages<{ id: string; data: RadarItem }>("technologies", (a, b) =>
    db.from("radar_items").select("id,data").order("id").range(a, b),
  );
  const [config, stewardship, events, later, decisions] = await Promise.all([
    db.rpc("radar_config_public"),
    closed
      ? []
      : reportPages<StewardshipRow>("ownership", (a, b) =>
          db
            .from("technology_stewardship")
            .select("item_id,owner_team,owner_user_id,dependencies,relations")
            .order("item_id")
            .range(a, b),
        ),
    reportPages<ChangeEventRow>("changes", (a, b) =>
      db
        .from("radar_change_events")
        .select("item_id,operation,created_at,before,after")
        .in("operation", ["create", "delete"])
        .gte("created_at", start)
        .lt("created_at", end)
        .order("created_at")
        .order("id")
        .range(a, b),
    ),
    closed
      ? reportPages<ChangeEventRow>("quarter-end history", (a, b) =>
          db
            .from("radar_change_events")
            .select("item_id,operation,created_at,before")
            .gte("created_at", end)
            .order("created_at")
            .order("id")
            .range(a, b),
        )
      : [],
    loadDecisions(db, start, end, scheduled),
  ]);
  const categories = rows<{ key: string; value: unknown }>("configuration", config).find(
    (c) => c.key === "categories",
  )?.value;
  if (!Array.isArray(categories))
    throw new Error("Cannot generate report: categories unavailable.");
  return buildQuarterlyReport({
    period,
    now,
    categories,
    items: quarterEndItems(
      items.map((r) => ({ ...r.data, id: r.id })),
      later,
    ),
    stewardship,
    changeEvents: events,
    decisions,
    historicalRisk: closed,
  });
}

async function loadDecisions(
  db: SupabaseClient,
  start: string,
  end: string,
  scheduled: boolean,
): Promise<DecisionRow[]> {
  if (scheduled) {
    const { jobFeatureAllowed } = await import("./features.server");
    if (!(await jobFeatureAllowed("governance_committee"))) return [];
    // The interactive RPC requires auth.uid(). A cron job has no interactive user.
    const decisions = await reportPages<DecisionRow & { gov_items: { title: string } }>(
      "public decisions",
      (a, b) =>
        db
          .from("gov_decisions")
          .select("decision,outcome,decided_at,gov_items!inner(title)")
          .eq("is_public", true)
          .in("outcome", ["approved", "approved_with_conditions", "rejected"])
          .gte("decided_at", start)
          .lt("decided_at", end)
          .order("decided_at")
          .order("id")
          .range(a, b),
    );
    return decisions.map((d) => ({ ...d, title: d.gov_items.title }));
  }
  const decisions = rows<DecisionRow>("public decisions", await db.rpc("gov_public_decisions", {}));
  if (
    decisions.length >= 500 &&
    !decisions.some((d) => d.decided_at && Date.parse(d.decided_at) < Date.parse(start))
  )
    throw new Error("Cannot generate report: the public decision history may be incomplete.");
  return decisions;
}
