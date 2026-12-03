/**
 * Tech Radar self-hosted: what the query compiler needs to know about the database
 * (columns and types, keys, foreign keys, functions), read from pg_catalog and cached.
 */
import type { Sql } from "./db";

export interface Column {
  name: string;
  type: string; // format_type, e.g. "text", "uuid", "timestamp with time zone", "text[]"
  isArray: boolean;
  isJson: boolean;
  generated: boolean;
}

export interface Relation {
  schema: string;
  name: string;
  kind: string; // r table, v view, m matview, p partitioned, f foreign
  columns: Map<string, Column>;
  pk: string[];
}

export interface ForeignKey {
  name: string;
  from: { schema: string; table: string; cols: string[] };
  to: { schema: string; table: string; cols: string[] };
}

export interface FnArg {
  name: string;
  type: string;
  isArray: boolean;
  isJson: boolean;
  hasDefault: boolean;
}

export interface Fn {
  schema: string;
  name: string;
  args: FnArg[];
  returnsSet: boolean;
  /** "scalar" | "composite" | "void" | "record" (RETURNS TABLE / SETOF record) */
  returnKind: "scalar" | "composite" | "void" | "record";
  returnType: string;
}

export interface Catalog {
  relations: Map<string, Relation>; // key "schema.name"
  fks: ForeignKey[];
  fns: Map<string, Fn[]>; // key "schema.name"
  loadedAt: number;
}

const EXPOSED = ["public", "storage"];

export async function loadCatalog(sql: Sql): Promise<Catalog> {
  const cols = await sql<
    {
      schema: string;
      rel: string;
      kind: string;
      col: string;
      type: string;
      cat: string;
      gen: string;
      num: number;
    }[]
  >`
    select n.nspname as schema, c.relname as rel, c.relkind::text as kind, a.attname as col,
           format_type(a.atttypid, a.atttypmod) as type, t.typcategory::text as cat,
           a.attgenerated::text as gen, a.attnum as num
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      join pg_type t on t.oid = a.atttypid
     where n.nspname = any(${EXPOSED}) and c.relkind in ('r','v','m','p','f')
     order by 1, 2, a.attnum`;
  const relations = new Map<string, Relation>();
  for (const r of cols) {
    const key = `${r.schema}.${r.rel}`;
    let rel = relations.get(key);
    if (!rel)
      relations.set(
        key,
        (rel = { schema: r.schema, name: r.rel, kind: r.kind, columns: new Map(), pk: [] }),
      );
    rel.columns.set(r.col, {
      name: r.col,
      type: r.type,
      isArray: r.cat === "A",
      isJson: r.type === "json" || r.type === "jsonb",
      generated: r.gen !== "",
    });
  }
  const pks = await sql<{ schema: string; rel: string; cols: string[] }[]>`
    select n.nspname as schema, c.relname as rel,
           array(select a.attname from unnest(i.indkey) with ordinality k(attnum, ord)
                 join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum order by k.ord)::text[] as cols
      from pg_index i join pg_class c on c.oid = i.indrelid join pg_namespace n on n.oid = c.relnamespace
     where i.indisprimary and n.nspname = any(${EXPOSED})`;
  for (const p of pks) {
    const rel = relations.get(`${p.schema}.${p.rel}`);
    if (rel) rel.pk = p.cols;
  }
  const fkRows = await sql<
    { name: string; fs: string; ft: string; fc: string[]; ts: string; tt: string; tc: string[] }[]
  >`
    select con.conname as name, fn.nspname as fs, fc.relname as ft,
           array(select a.attname from unnest(con.conkey) with ordinality k(n, o)
                 join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.n order by k.o)::text[] as fc,
           tn.nspname as ts, tc.relname as tt,
           array(select a.attname from unnest(con.confkey) with ordinality k(n, o)
                 join pg_attribute a on a.attrelid = con.confrelid and a.attnum = k.n order by k.o)::text[] as tc
      from pg_constraint con
      join pg_class fc on fc.oid = con.conrelid join pg_namespace fn on fn.oid = fc.relnamespace
      join pg_class tc on tc.oid = con.confrelid join pg_namespace tn on tn.oid = tc.relnamespace
     where con.contype = 'f' and fn.nspname = any(${EXPOSED})`;
  const fks: ForeignKey[] = fkRows.map((f) => ({
    name: f.name,
    from: { schema: f.fs, table: f.ft, cols: f.fc },
    to: { schema: f.ts, table: f.tt, cols: f.tc },
  }));

  const fnRows = await sql<
    {
      schema: string;
      name: string;
      argnames: string[] | null;
      argtypes: string[];
      argcats: string[];
      nargs: number;
      ndefaults: number;
      retset: boolean;
      rettype: string;
      rettyptype: string;
      retkind: string;
    }[]
  >`
    select n.nspname as schema, p.proname as name,
           case when p.proargnames is null then null else array(
             select u.nm from unnest(p.proargnames, coalesce(p.proargmodes::text[],
               array_fill('i'::text, array[cardinality(p.proargnames)]))) u(nm, md)
              where u.md in ('i','b','v'))::text[] end as argnames,
           array(select format_type(t.oid, null) from unnest(p.proargtypes::oid[]) with ordinality t(oid, n)
                  order by t.n)::text[] as argtypes,
           array(select (select ty.typcategory::text from pg_type ty where ty.oid = t.oid)
                   from unnest(p.proargtypes::oid[]) with ordinality t(oid, n) order by t.n)::text[] as argcats,
           p.pronargs::int as nargs, p.pronargdefaults::int as ndefaults, p.proretset as retset,
           format_type(p.prorettype, null) as rettype, rt.typtype::text as rettyptype,
           coalesce(p.prokind::text, 'f') as retkind
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      join pg_type rt on rt.oid = p.prorettype
     where n.nspname = any(${EXPOSED}) and p.prokind = 'f'`;
  const fns = new Map<string, Fn[]>();
  for (const f of fnRows) {
    const names = f.argnames ?? [];
    const firstDefault = f.nargs - f.ndefaults;
    const args: FnArg[] = f.argtypes.map((type, i) => ({
      name: names[i] ?? "",
      type,
      isArray: f.argcats[i] === "A",
      isJson: type === "json" || type === "jsonb",
      hasDefault: i >= firstDefault,
    }));
    const returnKind: Fn["returnKind"] =
      f.rettype === "void"
        ? "void"
        : f.rettype === "record"
          ? "record"
          : f.rettyptype === "c"
            ? "composite"
            : "scalar";
    const key = `${f.schema}.${f.name}`;
    const list = fns.get(key) ?? [];
    list.push({
      schema: f.schema,
      name: f.name,
      args,
      returnsSet: f.retset,
      returnKind,
      returnType: f.rettype,
    });
    fns.set(key, list);
  }
  return { relations, fks, fns, loadedAt: Date.now() };
}

let cached: Promise<Catalog> | undefined;

export function catalog(sql: Sql, reload = false): Promise<Catalog> {
  if (!cached || reload) {
    cached = loadCatalog(sql);
    cached.catch(() => (cached = undefined));
  }
  return cached;
}
