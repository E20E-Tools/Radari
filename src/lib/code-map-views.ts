/**
 * Layouts for the Component map's extra views (Settings -> System health -> Component map ->
 * Views), modelled on codeflow's view menu: graph, treemap, matrix, tree, flow, cluster, bundle and
 * layers. Pure and deterministic (no random seeds, no animation), so the pictures are the same on
 * every load and in the UI gate. Files and folders come from the map only: paths, kinds, line
 * counts and import links. Nothing here reads source code.
 */
import {
  KIND_LABELS,
  importCycles,
  rankByImpact,
  type CodeIndex,
  type ModuleKind,
  type WalkOptions,
} from "./code-map.shared";

export const VIEWS = [
  { id: "graph", label: "Graph", hint: "Folders as circles; lines are imports between them." },
  {
    id: "treemap",
    label: "Treemap",
    hint: "Every file as a box sized by its lines, inside its folder.",
  },
  {
    id: "matrix",
    label: "Matrix",
    hint: "How many imports go from each folder (row) to each folder (column).",
  },
  { id: "tree", label: "Tree", hint: "The folder tree with every file." },
  {
    id: "flow",
    label: "Flow",
    hint: "Imports flowing from the folders that use code to the folders that provide it.",
  },
  { id: "cluster", label: "Cluster", hint: "Each folder as a box with one dot per file." },
  {
    id: "bundle",
    label: "Bundle",
    hint: "Folders around a circle; curves are imports between them.",
  },
  {
    id: "layers",
    label: "Layers",
    hint: "Files grouped by kind (pages, components, server functions…) and the imports between kinds.",
  },
] as const;
export type ViewId = (typeof VIEWS)[number]["id"];
export const isViewId = (v: unknown): v is ViewId => VIEWS.some((x) => x.id === v);

export type ColorBy = "folder" | "kind";

/** Decorative colours (mid lightness, readable on light and dark). Facts are never colour-only. */
export const PALETTE = [
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#8b5cf6",
  "#06b6d4",
  "#ef4444",
  "#84cc16",
  "#f97316",
  "#64748b",
];

/** Order of kinds from the outside in: pages first, plain modules last. */
export const KIND_ORDER: ModuleKind[] = [
  "route",
  "component",
  "hook",
  "server-functions",
  "server",
  "integration",
  "module",
];

/** Top-level folder of an area ("components/ui" -> "components"; "." stays "."). */
export const topFolder = (area: string) => (area === "." ? "." : area.split("/")[0]!);

/** Colour key of a file: its top-level folder or its kind. */
export function groupKey(ix: CodeIndex, i: number, by: ColorBy): string {
  const m = ix.map.modules[i]!;
  return by === "kind" ? m.kind : topFolder(m.area);
}

/** Stable colour per group, in a fixed order (kinds by KIND_ORDER, folders by name). */
export function colorScale(ix: CodeIndex, by: ColorBy): Map<string, string> {
  const keys =
    by === "kind" ? KIND_ORDER : [...new Set(ix.map.modules.map((m) => topFolder(m.area)))].sort();
  return new Map(keys.map((k, n) => [k, PALETTE[n % PALETTE.length]!]));
}

export const groupLabel = (key: string, by: ColorBy) =>
  by === "kind" ? (KIND_LABELS[key as ModuleKind] ?? key) : key === "." ? "src/" : `src/${key}`;

const follow = (flags: number, o: WalkOptions) => o.includeTypeOnly !== false || (flags & 2) === 0;

/* ------------------------------------------------------------------ folders */

export interface FolderInfo {
  area: string;
  files: number[];
  lines: number;
}

/** Folders (areas) sorted by name, with their files (largest first) and total lines. */
export function folders(ix: CodeIndex): FolderInfo[] {
  const map = new Map<string, FolderInfo>();
  ix.map.modules.forEach((m, i) => {
    let f = map.get(m.area);
    if (!f) map.set(m.area, (f = { area: m.area, files: [], lines: 0 }));
    f.files.push(i);
    f.lines += m.lines;
  });
  const lines = (i: number) => ix.map.modules[i]!.lines;
  for (const f of map.values())
    f.files.sort(
      (a, b) =>
        lines(b) - lines(a) || ix.map.modules[a]!.path.localeCompare(ix.map.modules[b]!.path),
    );
  return [...map.values()].sort((a, b) => a.area.localeCompare(b.area));
}

export interface FolderLink {
  from: string;
  to: string;
  links: number;
}

/** Imports between different folders, heaviest first. */
export function folderLinks(ix: CodeIndex, o: WalkOptions = {}): FolderLink[] {
  const counts = new Map<string, number>();
  for (const [a, b, flags] of ix.map.links) {
    if (!follow(flags, o)) continue;
    const x = ix.map.modules[a]?.area;
    const y = ix.map.modules[b]?.area;
    if (x === undefined || y === undefined || x === y) continue;
    const k = `${x}\n${y}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts]
    .map(([k, links]) => {
      const [from, to] = k.split("\n") as [string, string];
      return { from, to, links };
    })
    .sort((a, b) => b.links - a.links || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
}

/* ------------------------------------------------------------------ matrix */

export interface Matrix {
  areas: string[];
  /** counts[row][col]: imports from folder `row` to folder `col` (the diagonal is inside a folder). */
  counts: number[][];
  max: number;
}

export function folderMatrix(ix: CodeIndex, o: WalkOptions = {}): Matrix {
  const areas = folders(ix).map((f) => f.area);
  const pos = new Map(areas.map((a, n) => [a, n]));
  const counts = areas.map(() => areas.map(() => 0));
  let max = 0;
  for (const [a, b, flags] of ix.map.links) {
    if (!follow(flags, o)) continue;
    const r = pos.get(ix.map.modules[a]?.area ?? "");
    const c = pos.get(ix.map.modules[b]?.area ?? "");
    if (r === undefined || c === undefined) continue;
    const v = ++counts[r]![c]!;
    if (r !== c && v > max) max = v;
  }
  return { areas, counts, max };
}

/* ------------------------------------------------------------------ treemap */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Squarified treemap (Bruls, Huizing & van Wijk): lays `values` (any order; sorted largest first
 * internally) into `rect` with boxes as close to square as possible. Returns one rect per input,
 * in input order. Zero values get an empty rect.
 */
export function squarify(values: number[], rect: Rect): Rect[] {
  const out: Rect[] = values.map(() => ({ x: rect.x, y: rect.y, w: 0, h: 0 }));
  const total = values.reduce((s, v) => s + Math.max(0, v), 0);
  if (total <= 0 || rect.w <= 0 || rect.h <= 0) return out;
  const scale = (rect.w * rect.h) / total;
  const order = values
    .map((v, n) => ({ n, a: Math.max(0, v) * scale }))
    .filter((x) => x.a > 0)
    .sort((p, q) => q.a - p.a || p.n - q.n);
  let { x, y, w, h } = rect;
  const worst = (row: number[], side: number) => {
    const s = row.reduce((t, a) => t + a, 0);
    const mx = Math.max(...row);
    const mn = Math.min(...row);
    return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn));
  };
  let k = 0;
  while (k < order.length) {
    const side = Math.min(w, h);
    const row = [order[k]!.a];
    let end = k + 1;
    while (end < order.length) {
      const next = [...row, order[end]!.a];
      if (worst(next, side) > worst(row, side)) break;
      row.push(order[end]!.a);
      end++;
    }
    const sum = row.reduce((t, a) => t + a, 0);
    if (w >= h) {
      // Column on the left.
      const cw = sum / h;
      let cy = y;
      for (let j = k; j < end; j++) {
        const bh = order[j]!.a / cw;
        out[order[j]!.n] = { x, y: cy, w: cw, h: bh };
        cy += bh;
      }
      x += cw;
      w -= cw;
    } else {
      // Row on top.
      const rh = sum / w;
      let cx = x;
      for (let j = k; j < end; j++) {
        const bw = order[j]!.a / rh;
        out[order[j]!.n] = { x: cx, y, w: bw, h: rh };
        cx += bw;
      }
      y += rh;
      h -= rh;
    }
    k = end;
  }
  return out;
}

export interface TreemapFolder {
  area: string;
  rect: Rect;
  files: { index: number; rect: Rect }[];
}

/** Folders sized by lines, files inside sized by lines. `pad` leaves room for the folder name. */
export function treemapLayout(ix: CodeIndex, w: number, h: number, pad = 14): TreemapFolder[] {
  const fs = folders(ix);
  const outer = squarify(
    fs.map((f) => Math.max(1, f.lines)),
    { x: 0, y: 0, w, h },
  );
  return fs.map((f, n) => {
    const r = outer[n]!;
    const header = r.h > pad * 2.5 && r.w > 40 ? pad : 2;
    const inner = {
      x: r.x + 2,
      y: r.y + header,
      w: Math.max(0, r.w - 4),
      h: Math.max(0, r.h - header - 2),
    };
    const rects = squarify(
      f.files.map((i) => Math.max(1, ix.map.modules[i]!.lines)),
      inner,
    );
    return {
      area: f.area,
      rect: r,
      files: f.files.map((index, j) => ({ index, rect: rects[j]! })),
    };
  });
}

/* ------------------------------------------------------------------ tree */

export interface FolderNode {
  name: string;
  /** Folder path relative to src/ ("" for src itself). */
  path: string;
  folders: FolderNode[];
  files: number[];
  /** Files in this folder and below. */
  count: number;
  lines: number;
}

/** The folder hierarchy (including folders that hold only folders), sorted by name. */
export function folderTree(ix: CodeIndex): FolderNode {
  const root: FolderNode = { name: "src", path: "", folders: [], files: [], count: 0, lines: 0 };
  ix.map.modules.forEach((m, i) => {
    const parts = m.path.split("/").slice(0, -1);
    let node = root;
    node.count++;
    node.lines += m.lines;
    for (const part of parts) {
      let next = node.folders.find((f) => f.name === part);
      if (!next) {
        next = {
          name: part,
          path: node.path ? `${node.path}/${part}` : part,
          folders: [],
          files: [],
          count: 0,
          lines: 0,
        };
        node.folders.push(next);
      }
      node = next;
      node.count++;
      node.lines += m.lines;
    }
    node.files.push(i);
  });
  const sort = (n: FolderNode) => {
    n.folders.sort((a, b) => a.name.localeCompare(b.name));
    n.files.sort((a, b) => ix.map.modules[a]!.path.localeCompare(ix.map.modules[b]!.path));
    n.folders.forEach(sort);
  };
  sort(root);
  return root;
}

/* ------------------------------------------------------------------ graph */

export interface Point {
  x: number;
  y: number;
}

/**
 * Force-directed layout (Fruchterman-Reingold) for a small graph, deterministic: nodes start on a
 * circle in input order and cool over a fixed number of steps. Edge weight pulls harder.
 */
export function forceLayout(
  n: number,
  edges: { a: number; b: number; weight: number }[],
  w: number,
  h: number,
  steps = 300,
): Point[] {
  const pts: Point[] = Array.from({ length: n }, (_, i) => ({
    x: w / 2 + (w / 3) * Math.cos((2 * Math.PI * i) / Math.max(1, n)),
    y: h / 2 + (h / 3) * Math.sin((2 * Math.PI * i) / Math.max(1, n)),
  }));
  if (n < 2) return pts;
  const k = Math.sqrt((w * h) / n) * 0.75;
  const maxW = Math.max(1, ...edges.map((e) => e.weight));
  let temp = w / 8;
  for (let s = 0; s < steps; s++) {
    const d = pts.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        let dx = pts[i]!.x - pts[j]!.x;
        let dy = pts[i]!.y - pts[j]!.y;
        let dist = Math.hypot(dx, dy);
        if (dist < 0.01) {
          dx = 0.01 * (i - j);
          dy = 0.01;
          dist = Math.hypot(dx, dy);
        }
        const f = (k * k) / dist;
        d[i]!.x += (dx / dist) * f;
        d[i]!.y += (dy / dist) * f;
        d[j]!.x -= (dx / dist) * f;
        d[j]!.y -= (dy / dist) * f;
      }
    for (const e of edges) {
      const dx = pts[e.a]!.x - pts[e.b]!.x;
      const dy = pts[e.a]!.y - pts[e.b]!.y;
      const dist = Math.max(0.01, Math.hypot(dx, dy));
      const f = ((dist * dist) / k) * (0.3 + (0.7 * e.weight) / maxW);
      d[e.a]!.x -= (dx / dist) * f;
      d[e.a]!.y -= (dy / dist) * f;
      d[e.b]!.x += (dx / dist) * f;
      d[e.b]!.y += (dy / dist) * f;
    }
    for (let i = 0; i < n; i++) {
      // Gentle pull to the centre keeps unlinked folders on screen.
      d[i]!.x += (w / 2 - pts[i]!.x) * 0.05 * k * 0.01;
      d[i]!.y += (h / 2 - pts[i]!.y) * 0.05 * k * 0.01;
      const len = Math.max(0.01, Math.hypot(d[i]!.x, d[i]!.y));
      pts[i]!.x += (d[i]!.x / len) * Math.min(len, temp);
      pts[i]!.y += (d[i]!.y / len) * Math.min(len, temp);
    }
    temp = Math.max(0.5, temp * 0.98);
  }
  // Fit into the box with a margin.
  const m = 40;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const sx = (w - 2 * m) / Math.max(1, x1 - x0);
  const sy = (h - 2 * m) / Math.max(1, y1 - y0);
  return pts.map((p) => ({ x: m + (p.x - x0) * sx, y: m + (p.y - y0) * sy }));
}

/* ------------------------------------------------------------------ flow */

export interface FlowNode {
  key: string;
  value: number;
  y: number;
  h: number;
}
export interface FlowLink {
  from: string;
  to: string;
  links: number;
  y0: number;
  y1: number;
  w: number;
}

/**
 * Two-column flow (Sankey): folders that import on the left, folders they import from on the
 * right. Folders past the `limit` heaviest on each side are merged into "Other folders", so the
 * picture stays readable; folder cycles cannot break it because the columns are fixed.
 */
export function flowLayout(
  links: FolderLink[],
  height: number,
  limit = 12,
  gap = 6,
): { left: FlowNode[]; right: FlowNode[]; links: FlowLink[]; total: number } {
  const OTHER = "Other folders";
  const topKeys = (pick: (l: FolderLink) => string) => {
    const sums = new Map<string, number>();
    for (const l of links) sums.set(pick(l), (sums.get(pick(l)) ?? 0) + l.links);
    return new Set(
      [...sums]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, limit)
        .map(([k]) => k),
    );
  };
  const keepL = topKeys((l) => l.from);
  const keepR = topKeys((l) => l.to);
  const merged = new Map<string, number>();
  for (const l of links) {
    const f = keepL.has(l.from) ? l.from : OTHER;
    const t = keepR.has(l.to) ? l.to : OTHER;
    const k = `${f}\n${t}`;
    merged.set(k, (merged.get(k) ?? 0) + l.links);
  }
  const flows = [...merged].map(([k, n]) => {
    const [from, to] = k.split("\n") as [string, string];
    return { from, to, links: n };
  });
  const total = flows.reduce((s, f) => s + f.links, 0);
  const side = (pick: (f: { from: string; to: string }) => string) => {
    const sums = new Map<string, number>();
    for (const f of flows) sums.set(pick(f), (sums.get(pick(f)) ?? 0) + f.links);
    const keys = [...sums].sort(
      (a, b) =>
        Number(a[0] === OTHER) - Number(b[0] === OTHER) || b[1] - a[1] || a[0].localeCompare(b[0]),
    );
    const usable = Math.max(1, height - gap * Math.max(0, keys.length - 1));
    let y = 0;
    return keys.map(([key, value]) => {
      const node = { key, value, y, h: total ? (value * usable) / total : 0 };
      y += node.h + gap;
      return node;
    });
  };
  const left = side((f) => f.from);
  const right = side((f) => f.to);
  const scale = left[0] && left[0].value ? left[0].h / left[0].value : 0;
  const lo = new Map(left.map((n) => [n.key, n.y]));
  const ro = new Map(right.map((n) => [n.key, n.y]));
  const li = new Map(left.map((n, i) => [n.key, i]));
  const ri = new Map(right.map((n, i) => [n.key, i]));
  const out = flows
    .sort((a, b) => li.get(a.from)! - li.get(b.from)! || ri.get(a.to)! - ri.get(b.to)!)
    .map((f) => {
      const w = f.links * scale;
      const y0 = lo.get(f.from)! + w / 2;
      const y1 = ro.get(f.to)! + w / 2;
      lo.set(f.from, lo.get(f.from)! + w);
      ro.set(f.to, ro.get(f.to)! + w);
      return { ...f, y0, y1, w };
    });
  return { left, right, links: out, total };
}

/* ------------------------------------------------------------------ bundle */

/** Points on a circle, starting at 12 o'clock, clockwise. */
export function circlePoints(
  n: number,
  cx: number,
  cy: number,
  r: number,
): (Point & { angle: number })[] {
  return Array.from({ length: n }, (_, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(1, n);
    return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle), angle };
  });
}

/* ------------------------------------------------------------------ layers */

export interface KindLayer {
  kind: ModuleKind;
  files: number[];
  lines: number;
}

/** Files grouped by kind, in KIND_ORDER, and imports between kinds (row = importing kind). */
export function kindLayers(
  ix: CodeIndex,
  o: WalkOptions = {},
): { layers: KindLayer[]; counts: number[][] } {
  const layers: KindLayer[] = KIND_ORDER.map((kind) => ({ kind, files: [], lines: 0 }));
  const pos = new Map(KIND_ORDER.map((k, n) => [k, n]));
  ix.map.modules.forEach((m, i) => {
    const l = layers[pos.get(m.kind)!]!;
    l.files.push(i);
    l.lines += m.lines;
  });
  const counts = KIND_ORDER.map(() => KIND_ORDER.map(() => 0));
  for (const [a, b, flags] of ix.map.links) {
    if (!follow(flags, o)) continue;
    const r = pos.get(ix.map.modules[a]?.kind as ModuleKind);
    const c = pos.get(ix.map.modules[b]?.kind as ModuleKind);
    if (r === undefined || c === undefined) continue;
    counts[r]![c]!++;
  }
  return { layers, counts };
}

/* ------------------------------------------------------------------ checks */

export const LARGE_FILE_LINES = 600;
export const MANY_IMPORTS = 15;
/** Share of all files a change can reach before a file counts as "wide impact". */
export const WIDE_IMPACT_SHARE = 0.25;

export interface CodeCheck {
  id: "large" | "imports" | "no-importer" | "cycles" | "wide-impact";
  title: string;
  /** What the check measures. */
  rule: string;
  /** What to consider doing; a suggestion, not a verdict. */
  action: string;
  files: number[];
  /** For cycles: the groups; files is then every file in a cycle. */
  groups?: number[][];
}

/** Files a build loads without an import: the server entry, the router and the start files. */
const ENTRY = /^(server|router|start|client|ssr|routeTree\.gen)\.tsx?$/;

/**
 * Codeflow-style issue list, from file-level facts only (the map has no function data):
 * large files, files with many imports, files no other file imports, import cycles and files
 * whose change reaches a large share of the app.
 */
export function codeChecks(ix: CodeIndex, o: WalkOptions = {}): CodeCheck[] {
  const m = ix.map.modules;
  const byPath = (a: number, b: number) => m[a]!.path.localeCompare(m[b]!.path);
  const large = m
    .map((_, i) => i)
    .filter((i) => m[i]!.lines >= LARGE_FILE_LINES)
    .sort((a, b) => m[b]!.lines - m[a]!.lines || byPath(a, b));
  const imports = m
    .map((_, i) => i)
    .filter((i) => ix.uses[i]!.filter((e) => follow(e.flags, o)).length >= MANY_IMPORTS)
    .sort((a, b) => ix.uses[b]!.length - ix.uses[a]!.length || byPath(a, b));
  const noImporter = m
    .map((_, i) => i)
    .filter((i) => !m[i]!.route && ix.usedBy[i]!.length === 0 && !ENTRY.test(m[i]!.path))
    .sort(byPath);
  const cycles = importCycles(ix);
  const limit = Math.max(1, Math.ceil(m.length * WIDE_IMPACT_SHARE));
  const wide = rankByImpact(ix, o)
    .filter((r) => r.affected >= limit)
    .map((r) => r.index);
  return [
    {
      id: "wide-impact",
      title: "Wide change impact",
      rule: `A change can reach at least ${Math.round(WIDE_IMPACT_SHARE * 100)}% of all files (${limit}).`,
      action: "Change these with care and test broadly; keep their interfaces small and stable.",
      files: wide,
    },
    {
      id: "large",
      title: "Large files",
      rule: `${LARGE_FILE_LINES} lines or more.`,
      action: "Consider splitting by responsibility so each part is easier to review and test.",
      files: large,
    },
    {
      id: "imports",
      title: "Many imports",
      rule: `Imports ${MANY_IMPORTS} or more other files.`,
      action:
        "Check whether the file does too much; many imports also mean many reasons to change.",
      files: imports,
    },
    {
      id: "cycles",
      title: "Import cycles",
      rule: "Files that import each other at load time.",
      action: "Move the shared part into its own file so the imports go one way.",
      files: cycles.flat(),
      groups: cycles,
    },
    {
      id: "no-importer",
      title: "No importer found",
      rule: "No other file imports it and it is not a page or an entry file.",
      action:
        "It may be unused, or loaded another way (by name, by a tool or by a test); check before removing.",
      files: noImporter,
    },
  ];
}
