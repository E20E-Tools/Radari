/**
 * Architecture snapshot (Settings -> System health -> Architecture & diagrams).
 * A snapshot holds names and counts only: tables with planner row estimates, real foreign keys,
 * the Postgres version, which deployment is running, and which services are configured as
 * true/false. It never holds row contents or secret values (tested in architecture.test.ts).
 */
import { FEATURES } from "./features";

export type SnapshotSource = "first_run" | "manual" | "monthly";

export interface CatalogTable {
  schema: string;
  name: string;
  rows: number;
}
export interface CatalogForeignKey {
  from: string;
  columns: string[];
  to: string;
  on_delete: string;
}
export interface ArchitectureCatalog {
  postgres: string;
  tables: CatalogTable[];
  foreign_keys: CatalogForeignKey[];
}
export interface DeploymentInfo {
  platform: "vercel" | "node";
  id: string;
  commit: string | null;
  environment: string;
  region: string | null;
  build: string;
}
export interface SnapshotData {
  version: 1;
  deployment: DeploymentInfo;
  postgres: string;
  tables: CatalogTable[];
  foreignKeys: CatalogForeignKey[];
  services: Record<string, boolean>;
  jobs: { path: string; feature: string }[];
}
export interface ArchitectureSnapshot {
  id: string;
  created_at: string;
  source: SnapshotSource;
  deployment_id: string;
  data: SnapshotData;
}

/** Postgres identifiers allowed into a snapshot and into Mermaid text. Anything else is dropped. */
const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;
const QUALIFIED = /^[a-z_][a-z0-9_]{0,62}\.[a-z_][a-z0-9_]{0,62}$/;
const ON_DELETE = new Set(["cascade", "set null", "restrict", "set default", "no action"]);

/** Services reported as configured or not. Only the presence of each variable is read. */
export const SERVICE_ENV: Record<string, string[]> = {
  "AI provider key": ["GROQ_API_KEY", "OPENROUTER_API_KEY", "OPENAI_API_KEY"],
  "Email (Resend)": ["RESEND_API_KEY"],
  "Scheduled jobs (CRON_SECRET)": ["CRON_SECRET"],
  "Microsoft Entra SSO": ["ENTRA_CLIENT_SECRET"],
  "Slack webhook": ["SLACK_WEBHOOK_URL"],
  "Teams webhook": ["TEAMS_WEBHOOK_URL"],
  "GitHub integration": ["GITHUB_TOKEN"],
  "Diagram rebuild (GITHUB_DIAGRAMS_TOKEN)": ["GITHUB_DIAGRAMS_TOKEN"],
};

type Env = Record<string, string | undefined>;
const val = (env: Env, key: string) => {
  const v = env[key]?.trim();
  return v ? v : null;
};

export function deploymentInfo(env: Env, build: string): DeploymentInfo {
  const vercel = !!val(env, "VERCEL");
  const id =
    val(env, "VERCEL_DEPLOYMENT_ID") ?? val(env, "RADAR_DEPLOYMENT_ID") ?? `build-${build}`;
  return {
    platform: vercel ? "vercel" : "node",
    id: id.slice(0, 200),
    commit: (val(env, "VERCEL_GIT_COMMIT_SHA") ?? val(env, "GIT_COMMIT_SHA"))?.slice(0, 40) ?? null,
    environment: (val(env, "VERCEL_ENV") ?? val(env, "RADAR_ENV") ?? "self-hosted").slice(0, 40),
    region: (val(env, "VERCEL_REGION") ?? val(env, "RADAR_REGION"))?.slice(0, 40) ?? null,
    build,
  };
}

export function configuredServices(env: Env): Record<string, boolean> {
  return Object.fromEntries(
    Object.entries(SERVICE_ENV).map(([name, keys]) => [name, keys.some((k) => !!val(env, k))]),
  );
}

export const SCHEDULED_JOBS = FEATURES.flatMap((f) =>
  f.jobs.map((path) => ({ path, feature: f.key })),
);

/** Keeps only well-formed names; drops anything that could carry markup into the diagram. */
export function cleanCatalog(raw: unknown): ArchitectureCatalog {
  const c = (raw ?? {}) as Partial<ArchitectureCatalog>;
  const tables = (Array.isArray(c.tables) ? c.tables : [])
    .filter((t) => IDENT.test(String(t?.schema)) && IDENT.test(String(t?.name)))
    .map((t) => ({
      schema: t.schema,
      name: t.name,
      rows: Math.max(0, Math.round(Number(t.rows) || 0)),
    }));
  const foreignKeys = (Array.isArray(c.foreign_keys) ? c.foreign_keys : [])
    .filter(
      (f) =>
        QUALIFIED.test(String(f?.from)) &&
        QUALIFIED.test(String(f?.to)) &&
        Array.isArray(f?.columns) &&
        f.columns.length > 0 &&
        f.columns.every((col) => IDENT.test(String(col))),
    )
    .map((f) => ({
      from: f.from,
      columns: f.columns,
      to: f.to,
      on_delete: ON_DELETE.has(String(f.on_delete)) ? String(f.on_delete) : "no action",
    }));
  const postgres = /^[0-9][0-9A-Za-z .()_-]{0,60}$/.test(String(c.postgres))
    ? String(c.postgres)
    : "unknown";
  return { postgres, tables, foreign_keys: foreignKeys };
}

export function buildSnapshotData(catalog: unknown, env: Env, build: string): SnapshotData {
  const c = cleanCatalog(catalog);
  return {
    version: 1,
    deployment: deploymentInfo(env, build),
    postgres: c.postgres,
    tables: c.tables,
    foreignKeys: c.foreign_keys,
    services: configuredServices(env),
    jobs: SCHEDULED_JOBS,
  };
}

/** A deployment gets one automatic snapshot: when it has none yet. */
export function needsFirstRun(
  latest: Pick<ArchitectureSnapshot, "deployment_id"> | null,
  deploymentId: string,
  hasFirstRun: boolean,
): boolean {
  return !hasFirstRun && (!latest || latest.deployment_id !== deploymentId);
}

const fkKey = (f: { from: string; columns: string[]; to: string }) =>
  `${f.from}(${f.columns.join(",")})->${f.to}`;

/** The diagram draws the app's own tables (schema public); auth and storage belong to the platform. */
const drawnSchema = (f: { from: string }) => f.from.startsWith("public.");

/**
 * Compares the live foreign keys with the ones in the generated database diagram
 * (diagrams/database-schema-fks.json), so admins see when the picture is out of date.
 * Only keys that start in schema public are compared; keys from them to auth.users count.
 */
export function compareForeignKeys(
  live: CatalogForeignKey[],
  drawn: { from: string; columns: string[]; to: string }[],
): { onlyLive: string[]; onlyDrawn: string[] } {
  const liveKeys = new Set(live.filter(drawnSchema).map(fkKey));
  const drawnKeys = new Set(drawn.filter(drawnSchema).map(fkKey));
  return {
    onlyLive: [...liveKeys].filter((k) => !drawnKeys.has(k)).sort(),
    onlyDrawn: [...drawnKeys].filter((k) => !liveKeys.has(k)).sort(),
  };
}

/** Rate limits for the two admin buttons (per admin, per hour). */
export const ARCHITECTURE_LIMITS = { manualPerHour: 6, rebuildPerHour: 3 } as const;

/**
 * Stable short key for a drift set (FNV-1a), so the monthly notice repeats only when the set
 * changes: the same differences give the same key and the database skips the duplicate.
 */
export function driftKey(drift: { onlyLive: string[]; onlyDrawn: string[] }): string {
  const text = [...drift.onlyLive.map((k) => `+${k}`), ...drift.onlyDrawn.map((k) => `-${k}`)]
    .sort()
    .join("\n");
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** Counts for the history chart: tables, estimated rows and foreign keys in schema public. */
export function snapshotSummary(data: Partial<SnapshotData> | null | undefined): {
  tables: number;
  rows: number;
  foreignKeys: number;
} {
  const tables = (data?.tables ?? []).filter((t) => t.schema === "public");
  return {
    tables: tables.length,
    rows: tables.reduce((n, t) => n + (Number.isFinite(t.rows) ? Math.max(0, t.rows) : 0), 0),
    foreignKeys: (data?.foreignKeys ?? []).filter(drawnSchema).length,
  };
}
