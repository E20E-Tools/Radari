/**
 * Component map (Settings -> System health -> Component map). The map itself is built from the code
 * at build time by scripts/code-map.ts and read only by the admin server function in
 * code-map.functions.ts; it never ships in the browser bundle. These helpers turn it into
 * "what this uses", "what uses this" and "what a change here affects" (codeflow's blast radius).
 */

export type ModuleKind =
  "route" | "component" | "hook" | "server-functions" | "server" | "integration" | "module";

export interface CodeModule {
  /** Path relative to src/, e.g. "lib/features.ts". */
  path: string;
  /** Folder relative to src/ ("." for files directly in src/). */
  area: string;
  kind: ModuleKind;
  lines: number;
  /** Route path from createFileRoute, for files under routes/. */
  route?: string;
  /** Exported server functions (createServerFn). */
  serverFns?: string[];
  /** Tables and views read or written with `.from()`, checked against the schema. */
  tables?: string[];
  /** Database functions called with `.rpc()`, checked against the schema. */
  rpcs?: string[];
  /** Outside packages imported. */
  packages?: string[];
}

/** [from, to, flags]: indexes into modules; flags bit 1 = only loaded on demand, bit 2 = types only. */
export type CodeLink = [number, number, number];

export interface CodeMap {
  version: 1;
  modules: CodeModule[];
  links: CodeLink[];
}

export const LINK_DYNAMIC = 1;
export const LINK_TYPE_ONLY = 2;

export const KIND_LABELS: Record<ModuleKind, string> = {
  route: "Route",
  component: "Component",
  hook: "Hook",
  "server-functions": "Server functions",
  server: "Server-only module",
  integration: "Integration",
  module: "Module",
};

/**
 * URL of a file route: drops pathless layout segments ("_authenticated") and a trailing slash, so
 * "/_authenticated/manage" reads "/manage". API and layout routes keep their own path.
 */
export function routeLabel(route: string): string {
  const parts = route.split("/").filter((p) => p && !p.startsWith("_"));
  return "/" + parts.join("/");
}

/** Display name of a folder: "src/" for the src root ("."), "src/lib" otherwise. */
export function folderLabel(area: string): string {
  return area === "." ? "src/" : `src/${area}`;
}

export interface Neighbour {
  index: number;
  flags: number;
}

export interface CodeIndex {
  map: CodeMap;
  uses: Neighbour[][];
  usedBy: Neighbour[][];
  byPath: Map<string, number>;
}

export function indexCodeMap(map: CodeMap): CodeIndex {
  const n = map.modules.length;
  const uses: Neighbour[][] = Array.from({ length: n }, () => []);
  const usedBy: Neighbour[][] = Array.from({ length: n }, () => []);
  for (const [from, to, flags] of map.links) {
    if (from < 0 || to < 0 || from >= n || to >= n || from === to) continue;
    uses[from]!.push({ index: to, flags });
    usedBy[to]!.push({ index: from, flags });
  }
  const byPath = new Map(map.modules.map((m, i) => [m.path, i]));
  return { map, uses, usedBy, byPath };
}

export interface WalkOptions {
  /** Follow `import type` links too (a type change still breaks type-checking). Default true. */
  includeTypeOnly?: boolean;
}

const follow = (flags: number, o: WalkOptions) =>
  o.includeTypeOnly !== false || (flags & LINK_TYPE_ONLY) === 0;

/**
 * Everything reached from `start` along `edges`, with its distance (1 = direct). Breadth-first, so
 * each module appears once at its shortest distance. `start` itself is excluded.
 */
function walk(edges: Neighbour[][], start: number, o: WalkOptions): Map<number, number> {
  const seen = new Map<number, number>([[start, 0]]);
  let frontier = [start];
  for (let depth = 1; frontier.length; depth++) {
    const next: number[] = [];
    for (const i of frontier)
      for (const e of edges[i] ?? [])
        if (follow(e.flags, o) && !seen.has(e.index)) {
          seen.set(e.index, depth);
          next.push(e.index);
        }
    frontier = next;
  }
  seen.delete(start);
  return seen;
}

/** Modules that would be affected by a change to `start`: everything that imports it, transitively. */
export function impactOf(ix: CodeIndex, start: number, o: WalkOptions = {}): Map<number, number> {
  return walk(ix.usedBy, start, o);
}

/** Modules that `start` relies on, transitively. */
export function dependenciesOf(
  ix: CodeIndex,
  start: number,
  o: WalkOptions = {},
): Map<number, number> {
  return walk(ix.uses, start, o);
}

/** Impact size of every module, largest first (codeflow's "fragility"). */
export function rankByImpact(
  ix: CodeIndex,
  o: WalkOptions = {},
): { index: number; affected: number; direct: number }[] {
  return ix.map.modules
    .map((_, i) => ({
      index: i,
      affected: impactOf(ix, i, o).size,
      direct: ix.usedBy[i]!.filter((e) => follow(e.flags, o)).length,
    }))
    .sort(
      (a, b) =>
        b.affected - a.affected ||
        b.direct - a.direct ||
        ix.map.modules[a.index]!.path.localeCompare(ix.map.modules[b.index]!.path),
    );
}

/**
 * Import cycles: groups of modules that import each other at load time (static, non-type links;
 * Tarjan's strongly connected components). Each cycle is sorted by path; cycles largest first.
 */
export function importCycles(ix: CodeIndex): number[][] {
  const n = ix.map.modules.length;
  const order = new Array<number>(n).fill(-1);
  const low = new Array<number>(n).fill(0);
  const onStack = new Array<boolean>(n).fill(false);
  const stack: number[] = [];
  const out: number[][] = [];
  let counter = 0;
  const runtime = (e: Neighbour) => (e.flags & (LINK_DYNAMIC | LINK_TYPE_ONLY)) === 0;
  for (let root = 0; root < n; root++) {
    if (order[root] !== -1) continue;
    // Iterative DFS so a long chain cannot overflow the call stack.
    const work: [number, number][] = [[root, 0]];
    order[root] = low[root] = counter++;
    stack.push(root);
    onStack[root] = true;
    while (work.length) {
      const top = work[work.length - 1]!;
      const [v, k] = top;
      const edges = ix.uses[v]!.filter(runtime);
      if (k < edges.length) {
        top[1]++;
        const w = edges[k]!.index;
        if (order[w] === -1) {
          order[w] = low[w] = counter++;
          stack.push(w);
          onStack[w] = true;
          work.push([w, 0]);
        } else if (onStack[w]) {
          low[v] = Math.min(low[v]!, order[w]!);
        }
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent) low[parent[0]] = Math.min(low[parent[0]]!, low[v]!);
      if (low[v] === order[v]) {
        const group: number[] = [];
        let w: number;
        do {
          w = stack.pop()!;
          onStack[w] = false;
          group.push(w);
        } while (w !== v);
        if (group.length > 1) out.push(group);
      }
    }
  }
  const path = (i: number) => ix.map.modules[i]!.path;
  return out
    .map((g) => g.sort((a, b) => path(a).localeCompare(path(b))))
    .sort((a, b) => b.length - a.length || path(a[0]!).localeCompare(path(b[0]!)));
}

export interface AreaLink {
  area: string;
  /** Number of module-to-module links between the two areas. */
  links: number;
}

export interface AreaSummary {
  area: string;
  modules: number[];
  uses: AreaLink[];
  usedBy: AreaLink[];
}

/** Folder-level view: which folders rely on which (links inside one folder are not counted). */
export function areaGraph(ix: CodeIndex, o: WalkOptions = {}): Map<string, AreaSummary> {
  const areas = new Map<string, AreaSummary>();
  const get = (area: string) => {
    let a = areas.get(area);
    if (!a) areas.set(area, (a = { area, modules: [], uses: [], usedBy: [] }));
    return a;
  };
  ix.map.modules.forEach((m, i) => get(m.area).modules.push(i));
  const counts = new Map<string, number>();
  for (const [from, to, flags] of ix.map.links) {
    if (!follow(flags, o)) continue;
    const a = ix.map.modules[from]?.area;
    const b = ix.map.modules[to]?.area;
    if (a === undefined || b === undefined || a === b) continue;
    const key = `${a}\n${b}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const [key, links] of counts) {
    const [a, b] = key.split("\n") as [string, string];
    get(a).uses.push({ area: b, links });
    get(b).usedBy.push({ area: a, links });
  }
  const byWeight = (x: AreaLink, y: AreaLink) => y.links - x.links || x.area.localeCompare(y.area);
  for (const a of areas.values()) {
    a.uses.sort(byWeight);
    a.usedBy.sort(byWeight);
  }
  return areas;
}

export interface CodeMapSummary {
  modules: number;
  links: number;
  areas: number;
  routes: number;
  serverFns: number;
  tables: number;
  packages: number;
  cycles: number;
}

export function summarize(ix: CodeIndex): CodeMapSummary {
  const m = ix.map.modules;
  const set = (pick: (x: CodeModule) => string[] | undefined) =>
    new Set(m.flatMap((x) => pick(x) ?? [])).size;
  return {
    modules: m.length,
    links: ix.map.links.length,
    areas: new Set(m.map((x) => x.area)).size,
    routes: m.filter((x) => x.route).length,
    serverFns: m.reduce((n, x) => n + (x.serverFns?.length ?? 0), 0),
    tables: set((x) => x.tables),
    packages: set((x) => x.packages),
    cycles: importCycles(ix).length,
  };
}

/** Case-insensitive search over path, route, server functions and tables; best matches first. */
export function searchModules(ix: CodeIndex, query: string, limit = 40): number[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const scored: { i: number; score: number }[] = [];
  ix.map.modules.forEach((m, i) => {
    const path = m.path.toLowerCase();
    const base = path.slice(path.lastIndexOf("/") + 1);
    let score = -1;
    if (base.startsWith(q)) score = 0;
    else if (base.includes(q)) score = 1;
    else if (path.includes(q) || m.route?.toLowerCase().includes(q)) score = 2;
    else if (
      [...(m.serverFns ?? []), ...(m.tables ?? []), ...(m.rpcs ?? [])].some((x) =>
        x.toLowerCase().includes(q),
      )
    )
      score = 3;
    if (score >= 0) scored.push({ i, score });
  });
  return scored
    .sort(
      (a, b) =>
        a.score - b.score || ix.map.modules[a.i]!.path.localeCompare(ix.map.modules[b.i]!.path),
    )
    .slice(0, limit)
    .map((s) => s.i);
}

/** Groups a walk result by distance: [[distance, indexes sorted by path], ...]. */
export function byDistance(ix: CodeIndex, walked: Map<number, number>): [number, number[]][] {
  const groups = new Map<number, number[]>();
  for (const [i, d] of walked) {
    const g = groups.get(d);
    if (g) g.push(i);
    else groups.set(d, [i]);
  }
  const path = (i: number) => ix.map.modules[i]!.path;
  return [...groups.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([d, xs]) => [d, xs.sort((a, b) => path(a).localeCompare(path(b)))]);
}
