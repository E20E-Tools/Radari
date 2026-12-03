/**
 * Tech Radar self-hosted: a query builder with the supabase-js method names the app uses.
 * It only records the request (shared/spec.ts); `then` sends it through the transport.
 */
import type { Filter, OrderTerm, QueryKind, QueryResult, QuerySpec } from "../shared/spec";

export type Runner = (spec: QuerySpec, signal?: AbortSignal) => Promise<QueryResult>;

type Opts = { count?: "exact" | "planned" | "estimated"; head?: boolean };

class ResponseError extends Error {
  code: string | undefined;
  details: string | null | undefined;
  hint: string | null | undefined;
  constructor(e: {
    message: string;
    code?: string;
    details?: string | null;
    hint?: string | null;
  }) {
    super(e.message);
    this.name = "PostgrestError";
    this.code = e.code;
    this.details = e.details;
    this.hint = e.hint;
  }
}

/** One chainable request (select / insert / update / upsert / delete / rpc). */
export class QueryBuilder implements PromiseLike<QueryResult> {
  private spec: QuerySpec;
  private signal: AbortSignal | undefined;
  private throws = false;

  constructor(
    private readonly run: Runner,
    init: Partial<QuerySpec> & { kind: QueryKind; schema: string },
  ) {
    this.spec = { filters: [], order: [], ...init };
  }

  // ---------------------------------------------------------------- verbs
  select(columns?: string, opts?: Opts): this {
    this.spec.select = (columns ?? "*").replace(/\s+(?=(?:[^"]*"[^"]*")*[^"]*$)/g, "");
    if (opts?.count) this.spec.count = opts.count;
    if (opts?.head) this.spec.head = true;
    return this;
  }
  insert(
    values: QuerySpec["values"],
    opts?: { count?: Opts["count"]; defaultToNull?: boolean },
  ): this {
    this.spec.kind = "insert";
    if (values !== undefined) this.spec.values = values;
    this.spec.defaultToNull = opts?.defaultToNull ?? true;
    if (opts?.count) this.spec.count = opts.count;
    delete this.spec.select;
    return this;
  }
  upsert(
    values: QuerySpec["values"],
    opts?: {
      onConflict?: string;
      ignoreDuplicates?: boolean;
      count?: Opts["count"];
      defaultToNull?: boolean;
    },
  ): this {
    this.spec.kind = "upsert";
    if (values !== undefined) this.spec.values = values;
    this.spec.defaultToNull = opts?.defaultToNull ?? true;
    if (opts?.onConflict) this.spec.onConflict = opts.onConflict;
    if (opts?.ignoreDuplicates) this.spec.ignoreDuplicates = true;
    if (opts?.count) this.spec.count = opts.count;
    delete this.spec.select;
    return this;
  }
  update(values: Record<string, unknown>, opts?: { count?: Opts["count"] }): this {
    this.spec.kind = "update";
    this.spec.values = values;
    if (opts?.count) this.spec.count = opts.count;
    delete this.spec.select;
    return this;
  }
  delete(opts?: { count?: Opts["count"] }): this {
    this.spec.kind = "delete";
    if (opts?.count) this.spec.count = opts.count;
    delete this.spec.select;
    return this;
  }

  // ---------------------------------------------------------------- filters
  private add(col: string, op: string, value: unknown): this {
    this.spec.filters.push({ col, op, value });
    return this;
  }
  eq(col: string, v: unknown) {
    return this.add(col, "eq", v);
  }
  neq(col: string, v: unknown) {
    return this.add(col, "neq", v);
  }
  gt(col: string, v: unknown) {
    return this.add(col, "gt", v);
  }
  gte(col: string, v: unknown) {
    return this.add(col, "gte", v);
  }
  lt(col: string, v: unknown) {
    return this.add(col, "lt", v);
  }
  lte(col: string, v: unknown) {
    return this.add(col, "lte", v);
  }
  like(col: string, v: string) {
    return this.add(col, "like", v);
  }
  ilike(col: string, v: string) {
    return this.add(col, "ilike", v);
  }
  likeAllOf(col: string, v: string[]) {
    return this.add(col, "like(all)", v);
  }
  likeAnyOf(col: string, v: string[]) {
    return this.add(col, "like(any)", v);
  }
  ilikeAllOf(col: string, v: string[]) {
    return this.add(col, "ilike(all)", v);
  }
  ilikeAnyOf(col: string, v: string[]) {
    return this.add(col, "ilike(any)", v);
  }
  is(col: string, v: null | boolean) {
    return this.add(col, "is", v);
  }
  in(col: string, v: readonly unknown[]) {
    return this.add(col, "in", [...v]);
  }
  contains(col: string, v: unknown) {
    return this.add(col, "cs", v);
  }
  containedBy(col: string, v: unknown) {
    return this.add(col, "cd", v);
  }
  overlaps(col: string, v: unknown) {
    return this.add(col, "ov", v);
  }
  rangeGt(col: string, v: string) {
    return this.add(col, "sr", v);
  }
  rangeLt(col: string, v: string) {
    return this.add(col, "sl", v);
  }
  rangeGte(col: string, v: string) {
    return this.add(col, "nxl", v);
  }
  rangeLte(col: string, v: string) {
    return this.add(col, "nxr", v);
  }
  rangeAdjacent(col: string, v: string) {
    return this.add(col, "adj", v);
  }
  textSearch(
    col: string,
    query: string,
    opts?: { config?: string; type?: "plain" | "phrase" | "websearch" },
  ) {
    const op =
      opts?.type === "plain"
        ? "plfts"
        : opts?.type === "phrase"
          ? "phfts"
          : opts?.type === "websearch"
            ? "wfts"
            : "fts";
    return this.add(col, opts?.config ? `${op}(${opts.config})` : op, query);
  }
  match(query: Record<string, unknown>) {
    for (const [k, v] of Object.entries(query)) this.add(k, "eq", v);
    return this;
  }
  not(col: string, op: string, value: unknown) {
    this.spec.filters.push({ col, op, value, raw: typeof value === "string", negate: true });
    return this;
  }
  filter(col: string, op: string, value: unknown) {
    const negate = op.startsWith("not.");
    this.spec.filters.push({
      col,
      op: negate ? op.slice(4) : op,
      value,
      raw: typeof value === "string",
      negate,
    });
    return this;
  }
  or(expr: string, opts?: { referencedTable?: string; foreignTable?: string }) {
    const f: Filter = { or: expr };
    const ref = opts?.referencedTable ?? opts?.foreignTable;
    if (ref) f.referencedTable = ref;
    this.spec.filters.push(f);
    return this;
  }

  // ---------------------------------------------------------------- modifiers
  order(
    col: string,
    opts?: {
      ascending?: boolean;
      nullsFirst?: boolean;
      referencedTable?: string;
      foreignTable?: string;
    },
  ) {
    const t: OrderTerm = { col, ascending: opts?.ascending ?? true };
    if (opts?.nullsFirst !== undefined) t.nullsFirst = opts.nullsFirst;
    const ref = opts?.referencedTable ?? opts?.foreignTable;
    if (ref) t.referencedTable = ref;
    this.spec.order.push(t);
    return this;
  }
  private embedLimit(table: string, limit?: number, offset?: number) {
    const list = (this.spec.embedLimits ??= []);
    let e = list.find((x) => x.table === table);
    if (!e) list.push((e = { table }));
    if (limit !== undefined) e.limit = limit;
    if (offset !== undefined) e.offset = offset;
  }
  limit(n: number, opts?: { referencedTable?: string; foreignTable?: string }) {
    const ref = opts?.referencedTable ?? opts?.foreignTable;
    if (ref) this.embedLimit(ref, n);
    else this.spec.limit = n;
    return this;
  }
  range(from: number, to: number, opts?: { referencedTable?: string; foreignTable?: string }) {
    const ref = opts?.referencedTable ?? opts?.foreignTable;
    if (ref) this.embedLimit(ref, to - from + 1, from);
    else {
      this.spec.offset = from;
      this.spec.limit = to - from + 1;
    }
    return this;
  }
  single() {
    this.spec.single = "one";
    return this;
  }
  maybeSingle() {
    this.spec.single = "maybe";
    return this;
  }
  abortSignal(signal: AbortSignal) {
    this.signal = signal;
    return this;
  }
  throwOnError() {
    this.throws = true;
    return this;
  }
  returns() {
    return this;
  }
  overrideTypes() {
    return this;
  }
  csv(): this {
    throw new Error("csv() is not available in the self-hosted edition");
  }

  // ---------------------------------------------------------------- execution
  then<A = QueryResult, B = never>(
    onfulfilled?: ((value: QueryResult) => A | PromiseLike<A>) | null,
    onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return this.execute().then(onfulfilled, onrejected);
  }

  private async execute(): Promise<QueryResult> {
    let res: QueryResult;
    try {
      res = await this.run(this.spec, this.signal);
    } catch (e) {
      const aborted = e instanceof Error && e.name === "AbortError";
      res = {
        data: null,
        error: {
          message: e instanceof Error ? `${e.name}: ${e.message}` : String(e),
          code: aborted ? "20" : "",
          details: null,
          hint: null,
        },
        count: null,
        status: 0,
        statusText: "",
      };
    }
    if (this.throws && res.error) throw new ResponseError(res.error);
    return res;
  }
}
