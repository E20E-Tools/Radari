import { toast } from "sonner";
import type { Category, RadarItem } from "./radar-types";

export type ReplaceOperation =
  "replace_all" | "restore_defaults" | "restore_backup" | "restore_snapshot" | "import_replace";
const RINGS = ["adopt", "trial", "assess", "hold"];

export interface ReplacePreview {
  adds: string[];
  updates: string[];
  deletes: string[];
  unchanged: number;
  categoriesAdded: string[];
  categoriesRemoved: string[];
  errors: string[];
}

/** Same checks the database runs before any change; lets the dry run show problems first. */
export function validateReplace(items: RadarItem[], categories: Category[]): string[] {
  const errors: string[] = [];
  const catIds = new Set<string>();
  if (!categories.length) errors.push("No quadrants");
  for (const c of categories) {
    if (!c.id) errors.push("Quadrant without id");
    else if (catIds.has(c.id)) errors.push(`Duplicate quadrant id: ${c.id}`);
    catIds.add(c.id);
  }
  const seen = new Set<string>();
  for (const it of items) {
    if (!it.id || !it.name) {
      errors.push("Technology without id or name");
      continue;
    }
    if (seen.has(it.id)) errors.push(`Duplicate technology id: ${it.id}`);
    seen.add(it.id);
    if (!RINGS.includes(it.ring)) errors.push(`${it.id}: unknown ring "${it.ring}"`);
    if (!catIds.has(it.quadrant)) errors.push(`${it.id}: unknown quadrant "${it.quadrant}"`);
  }
  if (items.length > 2000) errors.push("More than 2000 technologies");
  return errors;
}

/** Dry-run difference between the current radar and the incoming data. Changes nothing. */
export function previewReplace(
  current: RadarItem[],
  next: RadarItem[],
  currentCats: Category[],
  nextCats: Category[],
): ReplacePreview {
  const cur = new Map(current.map((i) => [i.id, JSON.stringify(i)]));
  const nextIds = new Set(next.map((i) => i.id));
  const adds: string[] = [],
    updates: string[] = [];
  let unchanged = 0;
  for (const it of next) {
    const before = cur.get(it.id);
    if (before === undefined) adds.push(it.id);
    else if (before !== JSON.stringify(it)) updates.push(it.id);
    else unchanged++;
  }
  const curCat = new Set(currentCats.map((c) => c.id));
  const nextCat = new Set(nextCats.map((c) => c.id));
  return {
    adds,
    updates,
    unchanged,
    deletes: current.filter((i) => !nextIds.has(i.id)).map((i) => i.id),
    categoriesAdded: [...nextCat].filter((c) => !curCat.has(c)),
    categoriesRemoved: [...curCat].filter((c) => !nextCat.has(c)),
    errors: validateReplace(next, nextCats),
  };
}

export function previewText(p: ReplacePreview): string {
  return `Add: ${p.adds.length} · Update: ${p.updates.length} · Delete: ${p.deletes.length} · Unchanged: ${p.unchanged}\nNew quadrants: ${p.categoriesAdded.join(", ") || "—"} · Removed quadrants: ${p.categoriesRemoved.join(", ") || "—"}`;
}

/** Second confirmation passes only when the operation name is typed exactly. */
export function confirmsOperation(typed: string | null, op: ReplaceOperation): boolean {
  return (typed ?? "").trim() === op;
}

/** The UI supplies the preview decision and collects the exact typed operation. */
export function confirmDestructive(
  op: ReplaceOperation,
  p: ReplacePreview,
  confirmed: boolean,
  typed: () => string | null,
): boolean {
  if (p.errors.length) {
    toast.error("Cannot continue: " + p.errors.slice(0, 10).join(" · "), { duration: 10000 });
    return false;
  }
  return confirmed && confirmsOperation(typed(), op);
}

export function newIdempotencyKey(): string {
  return `op-${crypto.randomUUID()}`;
}
