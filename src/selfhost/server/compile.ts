/**
 * Tech Radar self-hosted: compiles a QuerySpec into one parameterised SQL statement.
 * Identifiers are checked against the catalog and quoted; every value is a bind parameter
 * cast to the column's own type. Row-level security applies because the statement runs as
 * the caller's role (execute.ts).
 */
import type { Filter, FilterLeaf, OrderTerm, QuerySpec } from "../shared/spec";
import type { Catalog, Column, Fn, ForeignKey, Relation } from "./catalog";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: string | null = null,
    readonly hint: string | null = null,
  ) {
    super(message);
  }
}

export interface Compiled {
  text: string;
  params: string[];
  /** How to read the result: rows (json array text in column `data`), scalar, void, or command count. */
  shape: "rows" | "scalar" | "void" | "command" | "object";
  countText?: string;
}

// ------------------------------------------------------------------ parsing

/** Splits at top-level commas, keeping parentheses and double-quoted text together. */
export function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quoted = false;
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === '"' && s[i - 1] !== "\\") quoted = !quoted;
    if (!quoted) {
      if (c === "(") depth++;
      else if (c === ")") depth--;
      else if (c === "," && depth === 0) {
        out.push(cur);
        cur = "";
        continue;
      }
    }
    cur += c;
  }
  if (cur !== "") out.push(cur);
  return out;
}

export type SelectNode =
  | { type: "star" }
  | { type: "count"; alias: string }
  | { type: "col"; path: string; alias: string | undefined; cast: string | undefined }
  | {
      type: "embed";
      name: string;
      alias: string;
      hint: string | undefined;
      inner: boolean;
      children: SelectNode[];
    };

export function parseSelect(s: string): SelectNode[] {
  const nodes: SelectNode[] = [];
  for (let item of splitTop(s)) {
    item = item.trim();
    if (!item) continue;
    if (item === "*") {
      nodes.push({ type: "star" });
      continue;
    }
    const open = item.indexOf("(");
    if (open > 0 && item.endsWith(")") && !/^count\(\)$/.test(item.replace(/^[^:]*:/, ""))) {
      const head = item.slice(0, open);
      const body = item.slice(open + 1, -1);
      let alias: string | undefined;
      let rest = head.replace(/^\.\.\./, "");
      const colon = rest.indexOf(":");
      if (colon > 0) {
        alias = rest.slice(0, colon);
        rest = rest.slice(colon + 1);
      }
      const parts = rest.split("!");
      const name = parts[0]!;
      let hint: string | undefined;
      let inner = false;
      for (const p of parts.slice(1)) {
        if (p === "inner") inner = true;
        else if (p === "left") inner = false;
        else hint = p;
      }
      nodes.push({
        type: "embed",
        name,
        alias: alias ?? name,
        hint,
        inner,
        children: parseSelect(body),
      });
      continue;
    }
    let alias: string | undefined;
    let rest = item;
    const colon = rest.search(/:(?!:)/);
    if (colon > 0 && rest[colon - 1] !== ":") {
      alias = rest.slice(0, colon);
      rest = rest.slice(colon + 1);
    }
    if (rest === "count" || rest === "count()") {
      nodes.push({ type: "count", alias: alias ?? "count" });
      continue;
    }
    let cast: string | undefined;
    const castAt = rest.indexOf("::");
    if (castAt > 0) {
      cast = rest.slice(castAt + 2);
      rest = rest.slice(0, castAt);
    }
    nodes.push({ type: "col", path: rest, alias, cast });
  }
  return nodes;
}

export type LogicNode =
  { kind: "and" | "or"; negate: boolean; items: LogicNode[] } | { kind: "leaf"; leaf: FilterLeaf };

/** Parses PostgREST logic text: `a.eq.1,and(b.gt.2,c.not.is.null)`. */
export function parseLogic(s: string, kind: "and" | "or" = "or", negate = false): LogicNode {
  const items: LogicNode[] = [];
  for (let term of splitTop(s)) {
    term = term.trim();
    const m = /^(not\.)?(and|or)\((.*)\)$/s.exec(term);
    if (m) {
      items.push(parseLogic(m[3]!, m[2] as "and" | "or", !!m[1]));
      continue;
    }
    const dot = term.indexOf(".");
    if (dot <= 0) throw new ApiError(400, "PGRST100", `"failed to parse logic tree (${s})"`);
    const col = term.slice(0, dot);
    let rest = term.slice(dot + 1);
    let neg = false;
    if (rest.startsWith("not.")) {
      neg = true;
      rest = rest.slice(4);
    }
    const dot2 = rest.indexOf(".");
    if (dot2 <= 0) throw new ApiError(400, "PGRST100", `"failed to parse filter (${term})"`);
    items.push({
      kind: "leaf",
      leaf: { col, op: rest.slice(0, dot2), value: rest.slice(dot2 + 1), raw: true, negate: neg },
    });
  }
  return { kind, negate, items };
}

/** PostgREST list text `(a,"b,c",d)` → values. */
export function parseList(s: string): string[] {
  const inner = s.trim().replace(/^\(/, "").replace(/\)$/, "");
  if (inner === "") return [];
  return splitTop(inner).map((v) => {
    v = v.trim();
    return v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1).replace(/\\"/g, '"') : v;
  });
}

// ------------------------------------------------------------------ helpers

export function q(id: string): string {
  if (!id || id.length > 63 || id.includes("\u0000"))
    throw new ApiError(400, "PGRST100", `invalid identifier "${id}"`);
  return `"${id.replace(/"/g, '""')}"`;
}

const TYPE_RE = /^[a-z_][a-z0-9_ ."(),]*(\[\])*$/i;
function safeType(t: string): string {
  if (!TYPE_RE.test(t)) throw new ApiError(400, "PGRST100", `invalid type "${t}"`);
  return t;
}

class Ctx {
  params: string[] = [];
  private n = 0;
  alias() {
    return `t${this.n++}`;
  }
  p(value: string, type?: string) {
    this.params.push(value);
    return type ? `$${this.params.length}::${safeType(type)}` : `$${this.params.length}`;
  }
}

function toText(v: unknown, col?: Column): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") {
    if (Array.isArray(v) && col?.isArray) return pgArray(v);
    return JSON.stringify(v);
  }
  return String(v);
}

function pgArray(values: unknown[]): string {
  return `{${values
    .map((x) =>
      x === null
        ? "NULL"
        : `"${String(typeof x === "object" ? JSON.stringify(x) : x)
            .replace(/\\/g, "\\\\")
            .replace(/"/g, '\\"')}"`,
    )
    .join(",")}}`;
}

function relationOf(cat: Catalog, schema: string, name: string): Relation {
  const rel = cat.relations.get(`${schema}.${name}`);
  if (!rel)
    throw new ApiError(
      404,
      "PGRST205",
      `Could not find the table '${schema}.${name}' in the schema cache`,
    );
  return rel;
}

interface ColRef {
  sql: string;
  type: string;
  col: Column | undefined;
}

/** `a`, `a->b->>c` against a relation alias. */
function colRef(rel: Relation | null, alias: string, path: string): ColRef {
  const m = /^([^-]+?)((?:->>?[^-]+)*)$/.exec(path);
  if (!m) throw new ApiError(400, "PGRST100", `invalid column "${path}"`);
  const name = m[1]!;
  const col = rel?.columns.get(name);
  if (rel && !col) throw new ApiError(400, "42703", `column ${rel.name}.${name} does not exist`);
  let sql = `${alias}.${q(name)}`;
  let type = col?.type ?? "text";
  const steps = m[2] ? (m[2].match(/->>?[^-]+/g) ?? []) : [];
  for (const step of steps) {
    const text = step.startsWith("->>");
    const key = step.slice(text ? 3 : 2);
    const keySql = /^-?\d+$/.test(key) ? key : `'${key.replace(/'/g, "''")}'`;
    sql += `${text ? "->>" : "->"}${keySql}`;
    type = text ? "text" : "jsonb";
  }
  return {
    sql: steps.length && col?.type === "json" ? sql : sql,
    type,
    col: steps.length ? undefined : col,
  };
}

// ------------------------------------------------------------------ filters

const CMP: Record<string, string> = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" };
const RANGE: Record<string, string> = { sl: "<<", sr: ">>", nxr: "&<", nxl: "&>", adj: "-|-" };

function leafSql(ctx: Ctx, rel: Relation | null, alias: string, f: FilterLeaf): string {
  const c = colRef(rel, alias, f.col);
  const raw = !!f.raw;
  const op = f.op;
  let out: string;
  const one = (v: unknown, type = c.type) =>
    v === null || v === undefined ? "NULL" : ctx.p(raw ? String(v) : toText(v, c.col), type);
  if (op in CMP) {
    out = `${c.sql} ${CMP[op]} ${one(f.value)}`;
  } else if (op === "in") {
    const list = raw ? parseList(String(f.value)) : (f.value as unknown[]);
    out = list.length ? `${c.sql} IN (${list.map((v) => one(v)).join(", ")})` : "false";
  } else if (op === "is") {
    const v = String(f.value).toLowerCase();
    if (v === "null") out = `${c.sql} IS NULL`;
    else if (v === "true") out = `${c.sql} IS TRUE`;
    else if (v === "false") out = `${c.sql} IS FALSE`;
    else if (v === "unknown") out = `${c.sql} IS UNKNOWN`;
    else throw new ApiError(400, "PGRST100", `invalid is value "${v}"`);
  } else if (/^i?like(\((all|any)\))?$/.test(op)) {
    const base = op.startsWith("ilike") ? "ILIKE" : "LIKE";
    const quant = /\(all\)/.test(op) ? "ALL" : /\(any\)/.test(op) ? "ANY" : "";
    const pat = (v: unknown) => ctx.p(String(v).replace(/\*/g, "%"), "text");
    if (quant) {
      const list = raw
        ? parseList(String(f.value).replace(/^\{/, "(").replace(/\}$/, ")"))
        : (f.value as unknown[]);
      out = `${c.sql}::text ${base} ${quant} (ARRAY[${list.map(pat).join(", ") || "NULL"}])`;
    } else out = `${c.sql}::text ${base} ${pat(f.value)}`;
  } else if (op === "cs" || op === "cd" || op === "ov") {
    const sym = op === "cs" ? "@>" : op === "cd" ? "<@" : "&&";
    let v: string;
    if (raw) {
      const s = String(f.value);
      v = c.type.endsWith("[]") && s.startsWith("(") ? pgArray(parseList(s)) : s;
    } else if (c.type === "jsonb" || c.type === "json") v = JSON.stringify(f.value);
    else if (Array.isArray(f.value)) v = pgArray(f.value);
    else v = String(f.value);
    const t = c.type === "json" ? "jsonb" : c.type;
    out = `${c.type === "json" ? `${c.sql}::jsonb` : c.sql} ${sym} ${ctx.p(v, t)}`;
  } else if (op in RANGE) {
    out = `${c.sql} ${RANGE[op]} ${one(f.value)}`;
  } else {
    const fts = /^(fts|plfts|phfts|wfts)(?:\(([a-z_]+)\))?$/.exec(op);
    if (!fts) throw new ApiError(400, "PGRST100", `unknown operator "${op}"`);
    const fn = {
      fts: "to_tsquery",
      plfts: "plainto_tsquery",
      phfts: "phraseto_tsquery",
      wfts: "websearch_to_tsquery",
    }[fts[1] as "fts"];
    const cfg = fts[2] ? `${ctx.p(fts[2], "regconfig")}, ` : "";
    const vec = c.type === "tsvector" ? c.sql : `to_tsvector(${cfg}${c.sql}::text)`;
    out = `${vec} @@ ${fn}(${cfg}${ctx.p(String(f.value), "text")})`;
  }
  return f.negate ? `NOT (${out})` : out;
}

function logicSql(ctx: Ctx, rel: Relation | null, alias: string, n: LogicNode): string {
  if (n.kind === "leaf") return leafSql(ctx, rel, alias, n.leaf);
  const parts = n.items.map((i) => logicSql(ctx, rel, alias, i));
  const joined = parts.length
    ? `(${parts.join(n.kind === "and" ? " AND " : " OR ")})`
    : n.kind === "and"
      ? "true"
      : "false";
  return n.negate ? `NOT ${joined}` : joined;
}

function filterSql(ctx: Ctx, rel: Relation | null, alias: string, filters: Filter[]): string[] {
  return filters.map((f) =>
    "or" in f ? logicSql(ctx, rel, alias, parseLogic(f.or)) : leafSql(ctx, rel, alias, f),
  );
}

function orderSql(rel: Relation | null, alias: string, order: OrderTerm[]): string {
  if (!order.length) return "";
  return (
    " ORDER BY " +
    order
      .map((o) => {
        const c = colRef(rel, alias, o.col);
        const nulls =
          o.nullsFirst === undefined ? "" : o.nullsFirst ? " NULLS FIRST" : " NULLS LAST";
        return `${c.sql} ${o.ascending ? "ASC" : "DESC"}${nulls}`;
      })
      .join(", ")
  );
}

function limitSql(limit?: number, offset?: number): string {
  let s = "";
  if (limit !== undefined) s += ` LIMIT ${Math.max(0, Math.floor(Number(limit)))}`;
  if (offset) s += ` OFFSET ${Math.max(0, Math.floor(Number(offset)))}`;
  return s;
}

// ------------------------------------------------------------------ embedding

interface Join {
  fk: ForeignKey;
  /** many-to-one: parent holds the key and the embed is an object. */
  toOne: boolean;
  target: Relation;
}

function resolveJoin(cat: Catalog, parent: Relation, name: string, hint: string | undefined): Join {
  const cands: Join[] = [];
  for (const fk of cat.fks) {
    if (fk.from.schema === parent.schema && fk.from.table === parent.name) {
      const target = cat.relations.get(`${fk.to.schema}.${fk.to.table}`);
      if (
        target &&
        (fk.to.table === name || (fk.from.cols.length === 1 && fk.from.cols[0] === name))
      )
        cands.push({ fk, toOne: true, target });
    }
    if (fk.to.schema === parent.schema && fk.to.table === parent.name) {
      const target = cat.relations.get(`${fk.from.schema}.${fk.from.table}`);
      if (target && fk.from.table === name) cands.push({ fk, toOne: false, target });
    }
  }
  let found = cands;
  if (hint) {
    found = cands.filter(
      (c) => c.fk.name === hint || c.fk.from.cols.join(",") === hint || c.target.name === hint,
    );
  }
  if (found.length === 1) return found[0]!;
  if (!found.length)
    throw new ApiError(
      400,
      "PGRST200",
      `Could not find a relationship between '${parent.name}' and '${name}' in the schema cache`,
    );
  throw new ApiError(
    300,
    "PGRST201",
    `Could not embed because more than one relationship was found for '${parent.name}' and '${name}'`,
  );
}

interface Scope {
  /** Filters / order / limits addressed to an embed (by alias or name). */
  filters: Map<string, Filter[]>;
  order: Map<string, OrderTerm[]>;
  limits: Map<string, { limit?: number; offset?: number }>;
}

function splitScope(spec: QuerySpec): { own: Filter[]; ownOrder: OrderTerm[]; scope: Scope } {
  const scope: Scope = { filters: new Map(), order: new Map(), limits: new Map() };
  const own: Filter[] = [];
  for (const f of spec.filters) {
    if ("or" in f) {
      if (f.referencedTable) push(scope.filters, f.referencedTable, { or: f.or });
      else own.push(f);
      continue;
    }
    const dot = f.col.indexOf(".");
    if (dot > 0 && !f.col.includes("->")) {
      push(scope.filters, f.col.slice(0, dot), { ...f, col: f.col.slice(dot + 1) });
    } else own.push(f);
  }
  const ownOrder: OrderTerm[] = [];
  for (const o of spec.order) {
    if (o.referencedTable) {
      const { referencedTable, ...rest } = o;
      push(scope.order, referencedTable, rest);
    } else ownOrder.push(o);
  }
  for (const l of spec.embedLimits ?? []) {
    const v: { limit?: number; offset?: number } = {};
    if (l.limit !== undefined) v.limit = l.limit;
    if (l.offset !== undefined) v.offset = l.offset;
    scope.limits.set(l.table, v);
  }
  return { own, ownOrder, scope };
}

function push<T>(m: Map<string, T[]>, k: string, v: T) {
  const list = m.get(k) ?? [];
  list.push(v);
  m.set(k, list);
}

/** Nested scope for an embed: entries `alias.x` become `x`. */
function childScope(scope: Scope, key: string): Scope {
  const next: Scope = { filters: new Map(), order: new Map(), limits: new Map() };
  const pre = `${key}.`;
  for (const [k, v] of scope.filters)
    if (k.startsWith(pre)) next.filters.set(k.slice(pre.length), v);
  for (const [k, v] of scope.order) if (k.startsWith(pre)) next.order.set(k.slice(pre.length), v);
  for (const [k, v] of scope.limits) if (k.startsWith(pre)) next.limits.set(k.slice(pre.length), v);
  return next;
}

function joinCond(j: Join, parentAlias: string, childAlias: string): string {
  const [pc, cc] = j.toOne ? [j.fk.from.cols, j.fk.to.cols] : [j.fk.to.cols, j.fk.from.cols];
  return pc.map((c, i) => `${childAlias}.${q(cc[i]!)} = ${parentAlias}.${q(c)}`).join(" AND ");
}

function embedFilters(
  ctx: Ctx,
  n: Extract<SelectNode, { type: "embed" }>,
  j: Join,
  alias: string,
  scope: Scope,
): string[] {
  const fs = [
    ...(scope.filters.get(n.alias) ?? []),
    ...(n.alias !== n.name ? (scope.filters.get(n.name) ?? []) : []),
  ];
  // Nested keys (`a.b.col`) belong to deeper embeds.
  return filterSql(
    ctx,
    j.target,
    alias,
    fs.filter((f) => "or" in f || !f.col.includes(".") || f.col.includes("->")),
  );
}

/** SELECT list for one level. */
function projection(
  ctx: Ctx,
  cat: Catalog,
  rel: Relation,
  alias: string,
  nodes: SelectNode[],
  scope: Scope,
  where: string[],
): string {
  const cols: string[] = [];
  for (const n of nodes) {
    if (n.type === "star") cols.push(`${alias}.*`);
    else if (n.type === "count") cols.push(`count(*) AS ${q(n.alias)}`);
    else if (n.type === "col") {
      const c = colRef(rel, alias, n.path);
      const name = n.alias ?? n.path.split(/->>?/).pop()!;
      cols.push(`${n.cast ? `${c.sql}::${safeType(n.cast)}` : c.sql} AS ${q(name)}`);
    } else {
      const j = resolveJoin(cat, rel, n.name, n.hint);
      const a = ctx.alias();
      const sub = childScope(scope, n.alias);
      const conds = [joinCond(j, alias, a), ...embedFilters(ctx, n, j, a, scope)];
      const onlyCount = n.children.length === 1 && n.children[0]!.type === "count";
      if (onlyCount) {
        const c = n.children[0] as { alias: string };
        cols.push(
          `(SELECT json_build_array(json_build_object(${sqlString(c.alias)}, count(*))) FROM ${q(j.target.schema)}.${q(j.target.name)} ${a} WHERE ${conds.join(" AND ")}) AS ${q(n.alias)}`,
        );
      } else {
        const inner = projection(
          ctx,
          cat,
          j.target,
          a,
          n.children.length ? n.children : [{ type: "star" }],
          sub,
          [],
        );
        const ord = orderSql(j.target, a, scope.order.get(n.alias) ?? []);
        const lim = scope.limits.get(n.alias);
        const body = `SELECT ${inner} FROM ${q(j.target.schema)}.${q(j.target.name)} ${a} WHERE ${conds.join(" AND ")}${ord}${limitSql(lim?.limit, lim?.offset)}`;
        cols.push(
          j.toOne
            ? `(SELECT row_to_json(_e) FROM (${body}) _e LIMIT 1) AS ${q(n.alias)}`
            : `(SELECT coalesce(json_agg(_e), '[]'::json) FROM (${body}) _e) AS ${q(n.alias)}`,
        );
      }
      if (n.inner) {
        const b = ctx.alias();
        const innerConds = [joinCond(j, alias, b), ...embedFilters(ctx, n, j, b, scope)];
        where.push(
          `EXISTS (SELECT 1 FROM ${q(j.target.schema)}.${q(j.target.name)} ${b} WHERE ${innerConds.join(" AND ")})`,
        );
      }
    }
  }
  return cols.length ? cols.join(", ") : `${alias}.*`;
}

function sqlString(s: string) {
  return `'${s.replace(/'/g, "''")}'`;
}

// ------------------------------------------------------------------ statements

function readBody(
  ctx: Ctx,
  cat: Catalog,
  rel: Relation,
  from: string,
  spec: QuerySpec,
): { rows: string; count: string } {
  const a = ctx.alias();
  const { own, ownOrder, scope } = splitScope(spec);
  const where = filterSql(ctx, rel, a, own);
  const nodes = parseSelect(spec.select ?? "*");
  const proj = projection(ctx, cat, rel, a, nodes, scope, where);
  const w = where.length ? ` WHERE ${where.join(" AND ")}` : "";
  const hasAggregate = nodes.some((n) => n.type === "count");
  const group =
    hasAggregate && nodes.some((n) => n.type === "col")
      ? ` GROUP BY ${nodes
          .filter((n): n is Extract<SelectNode, { type: "col" }> => n.type === "col")
          .map((n) => colRef(rel, a, n.path).sql)
          .join(", ")}`
      : "";
  return {
    rows: `SELECT ${proj} FROM ${from} ${a}${w}${group}${orderSql(rel, a, ownOrder)}${limitSql(spec.limit, spec.offset)}`,
    count: `SELECT count(*) AS n FROM ${from} ${a}${w}`,
  };
}

function writableColumns(rel: Relation, rows: Record<string, unknown>[]): string[] {
  const keys = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r)) keys.add(k);
  for (const k of keys) {
    const c = rel.columns.get(k);
    if (!c)
      throw new ApiError(
        400,
        "PGRST204",
        `Could not find the '${k}' column of '${rel.name}' in the schema cache`,
      );
  }
  return [...keys];
}

export function compile(spec: QuerySpec, cat: Catalog): Compiled {
  const ctx = new Ctx();
  const schema = spec.schema || "public";
  if (!["public", "storage"].includes(schema))
    throw new ApiError(406, "PGRST106", `The schema must be one of the following: public`);

  if (spec.kind === "rpc") return compileRpc(ctx, cat, spec, schema);

  const rel = relationOf(cat, schema, spec.table ?? "");
  const target = `${q(rel.schema)}.${q(rel.name)}`;

  if (spec.kind === "select") {
    const b = readBody(ctx, cat, rel, target, spec);
    return {
      text: `SELECT coalesce(json_agg(_r), '[]'::json)::text AS data FROM (${b.rows}) _r`,
      params: ctx.params,
      shape: "rows",
      ...(spec.count ? { countText: b.count } : {}),
    };
  }

  let stmt: string;
  // RETURNING target.* (not *): UPDATE ... FROM would also return the json record's columns.
  let ret = "*";
  if (spec.kind === "delete") {
    const a = ctx.alias();
    const where = filterSql(ctx, rel, a, spec.filters);
    stmt = `DELETE FROM ${target} AS ${a}${where.length ? ` WHERE ${where.join(" AND ")}` : ""}`;
  } else if (spec.kind === "update") {
    const values = (spec.values ?? {}) as Record<string, unknown>;
    const cols = writableColumns(rel, [values]);
    const a = ctx.alias();
    const where = filterSql(ctx, rel, a, spec.filters);
    if (!cols.length) throw new ApiError(400, "PGRST102", "Empty or invalid json");
    const v = ctx.p(JSON.stringify(values), "json");
    ret = `${a}.*`;
    stmt =
      `UPDATE ${target} AS ${a} SET ${cols.map((c) => `${q(c)} = _v.${q(c)}`).join(", ")} ` +
      `FROM json_populate_record(null::${target}, ${v}) _v${where.length ? ` WHERE ${where.join(" AND ")}` : ""}`;
  } else {
    const rows = Array.isArray(spec.values) ? spec.values : [spec.values ?? {}];
    const cols = writableColumns(rel, rows);
    if (!rows.length) return { text: "SELECT '[]'::text AS data", params: [], shape: "rows" };
    const v = ctx.p(JSON.stringify(rows), "json");
    const list = cols.map(q).join(", ");
    stmt = cols.length
      ? `INSERT INTO ${target} AS t_ins (${list}) SELECT ${list} FROM json_populate_recordset(null::${target}, ${v})`
      : `INSERT INTO ${target} DEFAULT VALUES`;
    if (spec.kind === "upsert") {
      const conflict = spec.onConflict ? spec.onConflict.split(",").map((s) => s.trim()) : rel.pk;
      if (!conflict.length)
        throw new ApiError(400, "PGRST100", "upsert needs a primary key or onConflict");
      for (const c of conflict)
        if (!rel.columns.has(c)) throw new ApiError(400, "42703", `column ${c} does not exist`);
      const upd = cols.filter((c) => !conflict.includes(c));
      stmt +=
        ` ON CONFLICT (${conflict.map(q).join(", ")}) ` +
        (spec.ignoreDuplicates || !upd.length
          ? "DO NOTHING"
          : `DO UPDATE SET ${upd.map((c) => `${q(c)} = EXCLUDED.${q(c)}`).join(", ")}`);
    }
  }

  if (spec.select === undefined) return { text: stmt, params: ctx.params, shape: "command" };

  // Rows to return: run the statement in a CTE, then project like a read.
  const b = readBody(ctx, cat, rel, "_m", { ...spec, filters: [] });
  return {
    text: `WITH _m AS (${stmt} RETURNING ${ret}) SELECT coalesce(json_agg(_r), '[]'::json)::text AS data FROM (${b.rows}) _r`,
    params: ctx.params,
    shape: "rows",
  };
}

function pickFunction(
  cat: Catalog,
  schema: string,
  name: string,
  args: Record<string, unknown>,
): Fn {
  const list = cat.fns.get(`${schema}.${name}`) ?? [];
  const given = Object.keys(args);
  const ok = list.filter(
    (f) =>
      given.every((g) => f.args.some((a) => a.name === g)) &&
      f.args.every((a) => a.hasDefault || given.includes(a.name)),
  );
  ok.sort((x, y) => x.args.length - y.args.length);
  if (ok[0]) return ok[0];
  throw new ApiError(
    404,
    "PGRST202",
    `Could not find the function ${schema}.${name}(${given.sort().join(", ")}) in the schema cache`,
    `Searched for the function ${schema}.${name} with parameters ${given.join(", ") || "none"}`,
  );
}

function compileRpc(ctx: Ctx, cat: Catalog, spec: QuerySpec, schema: string): Compiled {
  const args = spec.args ?? {};
  const fn = pickFunction(cat, schema, spec.fn ?? "", args);
  // The arguments travel as one jsonb parameter, added only when an argument reads it
  // (an unused parameter has no type PostgreSQL can infer).
  let payloadRef: string | undefined;
  const payloadParam = () => (payloadRef ??= ctx.p(JSON.stringify(args), "jsonb"));
  const argSql = fn.args
    .filter((a) => a.name in args)
    .map((a) => {
      const key = sqlString(a.name);
      let expr: string;
      if (args[a.name] === null) return `${q(a.name)} => NULL::${safeType(a.type)}`;
      const payload = payloadParam();
      if (a.isJson) expr = `(${payload} -> ${key})::${safeType(a.type)}`;
      else if (a.isArray)
        expr = `(CASE WHEN jsonb_typeof(${payload} -> ${key}) = 'array' THEN coalesce((SELECT array_agg(_x) FROM jsonb_array_elements_text(${payload} -> ${key}) _x), '{}') END)::${safeType(a.type)}`;
      else expr = `(${payload} ->> ${key})::${safeType(a.type)}`;
      return `${q(a.name)} => ${expr}`;
    })
    .join(", ");
  const call = `${q(fn.schema)}.${q(fn.name)}(${argSql})`;

  if (fn.returnKind === "void")
    return { text: `SELECT ${call}`, params: ctx.params, shape: "void" };
  if (fn.returnKind === "scalar" && !fn.returnsSet)
    return { text: `SELECT to_json(${call})::text AS data`, params: ctx.params, shape: "scalar" };
  if (fn.returnKind === "scalar") {
    return {
      text: `SELECT coalesce(json_agg(_s.v), '[]'::json)::text AS data FROM (SELECT v FROM ${call} AS t0(v)${limitSql(spec.limit, spec.offset)}) _s`,
      params: ctx.params,
      shape: "rows",
    };
  }
  // Composite or record results: filters, order, select and limits apply like a table.
  const pseudo: Relation = {
    schema: fn.schema,
    name: fn.name,
    kind: "f",
    columns: new Map(),
    pk: [],
  };
  const typeRel = fn.returnKind === "composite" ? findTypeRelation(cat, fn.returnType) : undefined;
  const rel = typeRel ?? pseudo;
  const a = ctx.alias();
  const relForCols = typeRel ?? null;
  const where = filterSql(ctx, relForCols, a, spec.filters);
  const nodes = parseSelect(spec.select ?? "*");
  const proj =
    typeRel && nodes.some((n) => n.type === "embed")
      ? projection(
          ctx,
          cat,
          rel,
          a,
          nodes,
          { filters: new Map(), order: new Map(), limits: new Map() },
          where,
        )
      : nodes
          .map((n) => {
            if (n.type === "star") return `${a}.*`;
            if (n.type === "col") {
              const c = colRef(relForCols, a, n.path);
              const nm = n.alias ?? n.path.split(/->>?/).pop()!;
              return `${n.cast ? `${c.sql}::${safeType(n.cast)}` : c.sql} AS ${q(nm)}`;
            }
            throw new ApiError(
              400,
              "PGRST100",
              "embedding is not supported on this function result",
            );
          })
          .join(", ");
  const w = where.length ? ` WHERE ${where.join(" AND ")}` : "";
  const rows = `SELECT ${proj} FROM ${call} ${a}${w}${orderSql(relForCols, a, spec.order)}${limitSql(spec.limit, spec.offset)}`;
  return {
    text: `SELECT coalesce(json_agg(_r), '[]'::json)::text AS data FROM (${rows}) _r`,
    params: ctx.params,
    shape: fn.returnsSet ? "rows" : "object",
    ...(spec.count ? { countText: `SELECT count(*) AS n FROM ${call} ${a}${w}` } : {}),
  };
}

function findTypeRelation(cat: Catalog, type: string): Relation | undefined {
  const [s, n] = type.includes(".") ? type.split(".") : ["public", type];
  return cat.relations.get(`${s!.replace(/"/g, "")}.${n!.replace(/"/g, "")}`);
}
