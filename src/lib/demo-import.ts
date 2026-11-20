import type { RadarItem } from "./radar-types";
import { checkRowCount, planImport, sanitizeItems } from "./data-safety";

export const DEMO_SNAPSHOT_FORMAT = "e20e-radar-demo";

export type DemoSnapshotData = {
  format: string;
  version: number;
  items: { id: string; sort: number; data: Record<string, unknown> }[];
  categories?: unknown;
  settings?: unknown;
  stewardship?: unknown;
};

export type DemoImportPlan =
  | {
      ok: true;
      items: RadarItem[];
      upserts: RadarItem[];
      adds: number;
      updates: number;
      skipped: number;
      warnings: string[];
    }
  | { ok: false; error: string };

/** Validates a stored demo snapshot and plans a non-destructive merge into the current radar. */
export function planDemoImport(snapshot: unknown, current: RadarItem[]): DemoImportPlan {
  if (!snapshot || typeof snapshot !== "object")
    return { ok: false, error: "Demo copy is not valid data" };
  const s = snapshot as Partial<DemoSnapshotData>;
  if (s.format !== DEMO_SNAPSHOT_FORMAT) return { ok: false, error: "Not a radar demo copy" };
  if (!Array.isArray(s.items)) return { ok: false, error: "Demo copy is missing its technologies" };
  const tooMany = checkRowCount(s.items.length, "merge");
  if (tooMany) return { ok: false, error: tooMany };

  const raw: RadarItem[] = [];
  for (const row of s.items) {
    if (!row || typeof row !== "object" || typeof row.id !== "string" || !row.id)
      return { ok: false, error: "Demo copy has a technology without an id" };
    if (!row.data || typeof row.data !== "object" || Array.isArray(row.data))
      return { ok: false, error: `Demo copy technology ${row.id} is damaged` };
    raw.push({ ...(row.data as Record<string, unknown>), id: row.id } as RadarItem);
  }

  const { items, problems } = sanitizeItems(raw);
  const plan = planImport(current, items, "merge");
  return { ok: true, items, ...plan, warnings: problems };
}
