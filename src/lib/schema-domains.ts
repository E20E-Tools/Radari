/**
 * Database domains for the domain map in Settings -> System health -> Architecture & diagrams.
 * Tables are grouped by name prefix; the first matching rule wins and anything unmatched belongs
 * to "platform", so every table is counted exactly once. `auth.*` tables are Supabase's own.
 * Counts come from the generated schema files, so the map follows each regenerated diagram.
 */
export type SchemaDomain =
  | "governance"
  | "requests"
  | "radar"
  | "usage"
  | "access"
  | "ai"
  | "messaging"
  | "platform"
  | "auth";

export const SCHEMA_DOMAINS: readonly SchemaDomain[] = [
  "governance",
  "requests",
  "radar",
  "usage",
  "access",
  "ai",
  "messaging",
  "platform",
  "auth",
];

const DOMAIN_RULES: readonly (readonly [SchemaDomain, readonly string[]])[] = [
  [
    "requests",
    [
      "technology_requests",
      "request_",
      "adopt_",
      "tech_assessment",
      "assessment_criteria",
      "evaluation_",
      "exit_plan",
    ],
  ],
  ["governance", ["gov_", "governance_"]],
  [
    "access",
    [
      "perm_",
      "user_roles",
      "admin_",
      "api_",
      "editor_quadrants",
      "technology_cybersecurity_grants",
      "technology_access_state",
      "security_",
    ],
  ],
  ["usage", ["team_usage", "teams", "usage_"]],
  ["ai", ["ai_", "assistant_"]],
  [
    "messaging",
    [
      "notification",
      "webhook_",
      "team_webhook_queue",
      "email_topics",
      "digest_email",
      "ticket_",
      "integration_connectors",
    ],
  ],
  [
    "radar",
    [
      "radar_",
      "external_references",
      "item_comments",
      "technology_",
      "lifecycle_",
      "tech_feedback",
      "review_",
      "saved_views",
      "user_follow",
    ],
  ],
];

/** Domain of a table, with or without its schema ("public.gov_items" or "gov_items"). */
export function schemaDomain(table: string): SchemaDomain {
  if (table.startsWith("auth.")) return "auth";
  const name = table.startsWith("public.") ? table.slice("public.".length) : table;
  for (const [domain, prefixes] of DOMAIN_RULES) {
    if (prefixes.some((p) => name === p || name.startsWith(p))) return domain;
  }
  return "platform";
}

export interface DomainLink {
  from: SchemaDomain;
  to: SchemaDomain;
  keys: number;
}

export interface DomainSummary {
  /** Tables per domain; "auth" counts the auth.* tables that drawn keys point at. */
  tables: Record<SchemaDomain, number>;
  /** Foreign keys whose two ends are in the same domain. */
  inner: Record<SchemaDomain, number>;
  /** Foreign keys between two domains, child domain first, largest first. */
  links: DomainLink[];
}

function zero(): Record<SchemaDomain, number> {
  return Object.fromEntries(SCHEMA_DOMAINS.map((d) => [d, 0])) as Record<SchemaDomain, number>;
}

/**
 * Group the drawn schema into domains. `tables` are public table names without schema;
 * `foreignKeys` have "schema.table" ends. Every key lands in exactly one of `inner` or `links`.
 */
export function domainSummary(
  tables: readonly string[],
  foreignKeys: readonly { from: string; to: string }[],
): DomainSummary {
  const counts = zero();
  const inner = zero();
  for (const t of new Set(tables)) counts[schemaDomain(t)] += 1;
  counts.auth = new Set(
    foreignKeys.flatMap((f) => [f.from, f.to]).filter((t) => t.startsWith("auth.")),
  ).size;
  const cross = new Map<string, DomainLink>();
  for (const f of foreignKeys) {
    const from = schemaDomain(f.from);
    const to = schemaDomain(f.to);
    if (from === to) {
      inner[from] += 1;
      continue;
    }
    const key = `${from}>${to}`;
    const link = cross.get(key) ?? { from, to, keys: 0 };
    link.keys += 1;
    cross.set(key, link);
  }
  const links = [...cross.values()].sort(
    (a, b) => b.keys - a.keys || a.from.localeCompare(b.from) || a.to.localeCompare(b.to),
  );
  return { tables: counts, inner, links };
}

/** Every public table name in the generated schema files, linked or not. */
export function schemaTableNames(
  unlinked: Record<string, readonly string[]>,
  foreignKeys: readonly { from: string; to: string }[],
): string[] {
  const names = new Set<string>();
  for (const list of Object.values(unlinked)) for (const t of list) names.add(t);
  for (const f of foreignKeys) {
    for (const end of [f.from, f.to]) {
      if (end.startsWith("public.")) names.add(end.slice("public.".length));
    }
  }
  return [...names].sort();
}
