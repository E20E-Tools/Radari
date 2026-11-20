export const RELATION_TYPES = [
  "depends_on",
  "built_on",
  "part_of",
  "integrates_with",
  "alternative_to",
  "replaces",
  "conflicts_with",
] as const;
export type RelationType = (typeof RELATION_TYPES)[number];

/** How a relation type reads, looks and behaves. One source for the map, the radar and details. */
export interface RelationInfo {
  /** Short label for filters, legends and lines: "built on". */
  word: string;
  /** Verb phrase for full sentences: "Argo CD is built on Kubernetes". */
  phrase: string;
  /** Wording from the target's side: "Docker is needed by Argo CD". */
  inverse: string;
  /** Symmetric types read the same both ways and are never drawn with an arrow. */
  symmetric: boolean;
  /** Directional "uses" types build the dependency chain (loops are warned about). */
  chain: boolean;
  /** One-line explanation shown when choosing the type. */
  hint: string;
  /** Line colour (works on light and dark cards) and dash pattern (for colour-blind readers). */
  color: string;
  dash: string | undefined;
}

export const RELATION_INFO: Record<RelationType, RelationInfo> = {
  depends_on: {
    word: "depends on",
    phrase: "depends on",
    inverse: "needed by",
    symmetric: false,
    chain: true,
    hint: "It cannot run or be used without the other.",
    color: "#7F77DD",
    dash: undefined,
  },
  built_on: {
    word: "built on",
    phrase: "is built on",
    inverse: "foundation for",
    symmetric: false,
    chain: true,
    hint: "It is built on top of the other as its base layer.",
    color: "#378ADD",
    dash: "8 3",
  },
  part_of: {
    word: "part of",
    phrase: "is part of",
    inverse: "contains",
    symmetric: false,
    chain: true,
    hint: "It is a component inside the other, larger platform.",
    color: "#1D9E75",
    dash: "1 3",
  },
  integrates_with: {
    word: "integrates with",
    phrase: "integrates with",
    inverse: "integrates with",
    symmetric: true,
    chain: false,
    hint: "They work together, but neither needs the other.",
    color: "#888780",
    dash: "2 3",
  },
  alternative_to: {
    word: "alternative to",
    phrase: "is an alternative to",
    inverse: "alternative to",
    symmetric: true,
    chain: false,
    hint: "They serve the same purpose; teams pick one.",
    color: "#BA7517",
    dash: "6 3",
  },
  replaces: {
    word: "replaces",
    phrase: "replaces",
    inverse: "replaced by",
    symmetric: false,
    chain: false,
    hint: "It takes over from the other, which is being phased out.",
    color: "#D85A30",
    dash: "10 4",
  },
  conflicts_with: {
    word: "conflicts with",
    phrase: "conflicts with",
    inverse: "conflicts with",
    symmetric: true,
    chain: false,
    hint: "They should not be used together.",
    color: "#E24B4A",
    dash: "3 2 1 2",
  },
};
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
