/**
 * Tech Radar self-hosted: the request a query builder sends to the app server.
 * The browser posts it to /_selfhost/v1/query; the server runs it in-process.
 * Nothing here is executable SQL: the server validates and compiles it (server/compile.ts).
 */

/** One filter. `value` is a JS value from the typed builder methods, or PostgREST text from `.filter()`. */
export interface FilterLeaf {
  col: string;
  op: string;
  value: unknown;
  /** True when `value` is PostgREST text (from .filter / .not / .or) rather than a JS value. */
  raw?: boolean;
  negate?: boolean;
}

/** A PostgREST logical expression, e.g. `a.eq.1,and(b.gt.2,c.is.null)`, from `.or()`. */
export interface FilterOr {
  or: string;
  referencedTable?: string;
}

export type Filter = FilterLeaf | FilterOr;

export interface OrderTerm {
  col: string;
  ascending: boolean;
  nullsFirst?: boolean;
  referencedTable?: string;
}

export type QueryKind = "select" | "insert" | "update" | "upsert" | "delete" | "rpc";

export interface QuerySpec {
  kind: QueryKind;
  schema: string;
  /** Table or view for every kind except rpc. */
  table?: string;
  /** Function name for rpc. */
  fn?: string;
  args?: Record<string, unknown>;
  /** PostgREST select string; undefined means `*` for reads and no returned rows for writes. */
  select?: string;
  filters: Filter[];
  order: OrderTerm[];
  limit?: number;
  offset?: number;
  /** Limit / offset for an embedded resource (`referencedTable`). */
  embedLimits?: { table: string; limit?: number; offset?: number }[];
  single?: "one" | "maybe";
  count?: "exact" | "planned" | "estimated";
  head?: boolean;
  values?: Record<string, unknown> | Record<string, unknown>[];
  onConflict?: string;
  ignoreDuplicates?: boolean;
  /** Insert/upsert: columns missing from a row get NULL (true) or their default (false). */
  defaultToNull?: boolean;
}

export interface WireError {
  message: string;
  code?: string;
  details?: string | null;
  hint?: string | null;
}

export interface QueryResult {
  data: unknown;
  error: WireError | null;
  count: number | null;
  status: number;
  statusText: string;
}

/** Where a query runs as: the signed-in user (token), a visitor, or the server's service role. */
export type Caller = { kind: "service" } | { kind: "anon" } | { kind: "token"; token: string };

export const SELFHOST_PREFIX = "/_selfhost/v1";
