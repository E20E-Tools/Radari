export const RELATION_TYPES = ["depends_on", "replaces", "integrates_with"] as const;
export type RelationType = (typeof RELATION_TYPES)[number];
export interface Relation {
  target: string;
  type: RelationType;
  note: string;
}
export interface RelationRow {
  item_id: string;
  dependencies?: string[];
  relations?: unknown;
  revision?: number;
}
/** Merge legacy dependencies with typed edges; a typed dependency supplies its note. */
export function normalizeRelations(
  dependencies: readonly string[] = [],
  relations: unknown = [],
): Relation[] {
  const result: Relation[] = [];
  if (Array.isArray(relations))
    for (const r of relations) {
      if (
        r &&
        typeof r.target === "string" &&
        RELATION_TYPES.includes(r.type) &&
        !result.some((x) => x.target === r.target && x.type === r.type)
      )
        result.push({
          target: r.target,
          type: r.type,
          note: typeof r.note === "string" ? r.note : "",
        });
    }
  for (const target of dependencies)
    if (!result.some((r) => r.target === target && r.type === "depends_on"))
      result.push({ target, type: "depends_on", note: "" });
  return result;
}
export function usedBy(itemId: string, allStewardship: readonly RelationRow[]) {
  return allStewardship.flatMap((row) =>
    normalizeRelations(row.dependencies, row.relations)
      .filter((r) => r.target === itemId)
      .map((r) => ({ ...r, source: row.item_id })),
  );
}
