import type { FeatureDefinition } from "./features";

/** One feature row as stored in the live database (feature_registry). */
export interface LiveFeature {
  key: string;
  core: boolean;
  default_on: boolean;
  depends_on: string[];
  depends_on_any: string[];
}
export interface LiveFacts {
  features: LiveFeature[];
  migrations: number;
  lastMigrationAt: number | null;
}
export interface DriftReport {
  ok: boolean;
  /** Plain-English lines, one per difference. */
  issues: string[];
}

const same = (a: readonly string[] = [], b: readonly string[] = []) =>
  [...a].sort().join(",") === [...b].sort().join(",");

/**
 * Compares what this deployed build expects (feature catalog, migration journal) with the live
 * database, so a missing migration or a switch that differs shows up before it bites.
 */
export function releaseDrift(
  catalog: readonly FeatureDefinition[],
  journal: { count: number; lastWhen: number | null },
  live: LiveFacts,
): DriftReport {
  const issues: string[] = [];
  const byKey = new Map(live.features.map((f) => [f.key, f]));
  for (const f of catalog) {
    const l = byKey.get(f.key);
    if (!l) {
      issues.push(`Switch "${f.nameEn}" (${f.key}) is missing from the database.`);
      continue;
    }
    if (l.core !== !!f.core) issues.push(`"${f.nameEn}": always-on differs.`);
    if (l.default_on !== f.defaultOn) issues.push(`"${f.nameEn}": default on/off differs.`);
    if (!same(l.depends_on, f.dependsOn) || !same(l.depends_on_any, f.dependsOnAny))
      issues.push(`"${f.nameEn}": requirements differ.`);
  }
  for (const l of live.features)
    if (!catalog.some((f) => f.key === l.key))
      issues.push(`Database switch "${l.key}" is not in this build.`);
  if (live.migrations < journal.count)
    issues.push(
      `Database has ${live.migrations} migrations; this build expects ${journal.count}. Apply the missing ones.`,
    );
  else if (
    live.migrations > journal.count ||
    (journal.lastWhen != null &&
      live.lastMigrationAt != null &&
      live.lastMigrationAt > journal.lastWhen)
  )
    issues.push("Database has migrations newer than this build. Deploy the latest code.");
  return { ok: issues.length === 0, issues };
}
