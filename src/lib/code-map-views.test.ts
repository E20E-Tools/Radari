import { describe, expect, test } from "bun:test";
import { LINK_TYPE_ONLY, indexCodeMap, type CodeMap, type CodeModule } from "./code-map.shared";
import {
  KIND_ORDER,
  VIEWS,
  circlePoints,
  codeChecks,
  colorScale,
  flowLayout,
  folderLinks,
  folderMatrix,
  folderTree,
  folders,
  forceLayout,
  isViewId,
  kindLayers,
  squarify,
  topFolder,
  treemapLayout,
} from "./code-map-views";

const mod = (path: string, extra: Partial<CodeModule> = {}): CodeModule => ({
  path,
  area: path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : ".",
  kind: "module",
  lines: 10,
  ...extra,
});

// routes/a -> components/b -> lib/x -> lib/y ; lib/y -(types)-> components/ui/c ; server.ts alone;
// lib/big.ts is large and imported by nobody; lib/p <-> lib/q form a cycle.
const map: CodeMap = {
  version: 1,
  modules: [
    mod("routes/a.tsx", { kind: "route", route: "/a" }), // 0
    mod("components/b.tsx", { kind: "component" }), // 1
    mod("lib/x.ts", { kind: "server-functions" }), // 2
    mod("lib/y.ts"), // 3
    mod("components/ui/c.tsx", { kind: "component", lines: 40 }), // 4
    mod("server.ts", { kind: "server" }), // 5
    mod("lib/big.ts", { lines: 900 }), // 6
    mod("lib/p.ts"), // 7
    mod("lib/q.ts"), // 8
  ],
  links: [
    [0, 1, 0],
    [1, 2, 0],
    [2, 3, 0],
    [3, 4, LINK_TYPE_ONLY],
    [7, 8, 0],
    [8, 7, 0],
    [0, 7, 0],
  ],
};
const ix = indexCodeMap(map);

describe("view registry", () => {
  test("eight views with unique ids", () => {
    expect(VIEWS.map((v) => v.id)).toEqual([
      "graph",
      "treemap",
      "matrix",
      "tree",
      "flow",
      "cluster",
      "bundle",
      "layers",
    ]);
    expect(isViewId("matrix")).toBe(true);
    expect(isViewId("code")).toBe(false);
  });
});

describe("folders", () => {
  test("groups files by folder with lines, largest file first", () => {
    const fs = folders(ix);
    expect(fs.map((f) => f.area)).toEqual([".", "components", "components/ui", "lib", "routes"]);
    const lib = fs.find((f) => f.area === "lib")!;
    expect(lib.lines).toBe(940);
    expect(map.modules[lib.files[0]!]!.path).toBe("lib/big.ts");
    expect(topFolder("components/ui")).toBe("components");
    expect(topFolder(".")).toBe(".");
  });

  test("links between folders skip links inside one folder and can drop type-only", () => {
    expect(folderLinks(ix)).toEqual([
      { from: "components", to: "lib", links: 1 },
      { from: "lib", to: "components/ui", links: 1 },
      { from: "routes", to: "components", links: 1 },
      { from: "routes", to: "lib", links: 1 },
    ]);
    expect(folderLinks(ix, { includeTypeOnly: false }).map((l) => l.to)).not.toContain(
      "components/ui",
    );
  });

  test("matrix counts rows importing columns, diagonal kept but not in max", () => {
    const m = folderMatrix(ix);
    const r = m.areas.indexOf("lib");
    expect(m.counts[r]![r]).toBe(3); // x->y, p->q, q->p
    expect(m.counts[m.areas.indexOf("routes")]![r]).toBe(1);
    expect(m.max).toBe(1);
  });

  test("tree nests folders and counts files below", () => {
    const t = folderTree(ix);
    expect(t.count).toBe(9);
    expect(t.folders.map((f) => f.name)).toEqual(["components", "lib", "routes"]);
    const comp = t.folders[0]!;
    expect(comp.count).toBe(2);
    expect(comp.folders[0]!.path).toBe("components/ui");
    expect(t.files.map((i) => map.modules[i]!.path)).toEqual(["server.ts"]);
  });
});

describe("treemap", () => {
  test("squarify fills the box exactly, areas proportional, input order kept", () => {
    const values = [6, 6, 4, 3, 2, 2, 1];
    const box = { x: 0, y: 0, w: 600, h: 400 };
    const rects = squarify(values, box);
    const total = values.reduce((a, b) => a + b, 0);
    rects.forEach((r, n) => {
      expect(r.w * r.h).toBeCloseTo((values[n]! / total) * 600 * 400, 3);
      expect(r.x).toBeGreaterThanOrEqual(-1e-9);
      expect(r.y).toBeGreaterThanOrEqual(-1e-9);
      expect(r.x + r.w).toBeLessThanOrEqual(600 + 1e-6);
      expect(r.y + r.h).toBeLessThanOrEqual(400 + 1e-6);
    });
    // Squarified: no box thinner than 1:4 for this classic example.
    for (const r of rects) expect(Math.max(r.w / r.h, r.h / r.w)).toBeLessThan(4);
  });

  test("squarify handles zero and empty input", () => {
    expect(squarify([], { x: 0, y: 0, w: 10, h: 10 })).toEqual([]);
    expect(squarify([0, 5], { x: 0, y: 0, w: 10, h: 10 })[0]).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });

  test("files sit inside their folder box", () => {
    for (const f of treemapLayout(ix, 900, 600))
      for (const { rect } of f.files) {
        expect(rect.x).toBeGreaterThanOrEqual(f.rect.x - 1e-6);
        expect(rect.y).toBeGreaterThanOrEqual(f.rect.y - 1e-6);
        expect(rect.x + rect.w).toBeLessThanOrEqual(f.rect.x + f.rect.w + 1e-6);
        expect(rect.y + rect.h).toBeLessThanOrEqual(f.rect.y + f.rect.h + 1e-6);
      }
  });
});

describe("graph, flow and bundle", () => {
  test("force layout is deterministic and inside the box", () => {
    const edges = [
      { a: 0, b: 1, weight: 3 },
      { a: 1, b: 2, weight: 1 },
    ];
    const a = forceLayout(4, edges, 900, 600);
    expect(forceLayout(4, edges, 900, 600)).toEqual(a);
    for (const p of a) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(900);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(600);
    }
    expect(forceLayout(1, [], 100, 100)).toHaveLength(1);
  });

  test("flow keeps totals and merges folders past the limit", () => {
    const links = folderLinks(ix);
    const f = flowLayout(links, 300, 2);
    expect(f.total).toBe(4);
    expect(f.left.reduce((s, n) => s + n.value, 0)).toBe(4);
    expect(f.right.reduce((s, n) => s + n.value, 0)).toBe(4);
    expect(f.left.length).toBeLessThanOrEqual(3);
    expect(f.left.at(-1)!.key).toBe("Other folders");
    // Bars stay within the height.
    for (const n of [...f.left, ...f.right]) expect(n.y + n.h).toBeLessThanOrEqual(300 + 1e-6);
  });

  test("circle points start at the top and go clockwise", () => {
    const [p0, p1] = circlePoints(4, 100, 100, 50);
    expect(p0!.x).toBeCloseTo(100);
    expect(p0!.y).toBeCloseTo(50);
    expect(p1!.x).toBeCloseTo(150);
  });
});

describe("layers and colours", () => {
  test("kinds in order with imports between them", () => {
    const { layers, counts } = kindLayers(ix);
    expect(layers.map((l) => l.kind)).toEqual(KIND_ORDER);
    const at = (k: string) => KIND_ORDER.indexOf(k as never);
    expect(layers[at("component")]!.files).toHaveLength(2);
    expect(counts[at("route")]![at("component")]).toBe(1);
    expect(counts[at("module")]![at("component")]).toBe(1); // lib/y -> c (types)
    expect(kindLayers(ix, { includeTypeOnly: false }).counts[at("module")]![at("component")]).toBe(
      0,
    );
  });

  test("colours are stable per group", () => {
    const c = colorScale(ix, "folder");
    expect([...c.keys()]).toEqual([".", "components", "lib", "routes"]);
    expect(colorScale(ix, "kind").get("route")).toBe(colorScale(ix, "kind").get("route")!);
  });
});

describe("checks", () => {
  const checks = Object.fromEntries(codeChecks(ix).map((c) => [c.id, c]));
  const paths = (xs: number[]) => xs.map((i) => map.modules[i]!.path);

  test("large files, cycles and files with no importer", () => {
    expect(paths(checks.large!.files)).toEqual(["lib/big.ts"]);
    expect(checks.cycles!.groups!.map(paths)).toEqual([["lib/p.ts", "lib/q.ts"]]);
    // Pages and the server entry are loaded without an import, so they are not listed.
    expect(paths(checks["no-importer"]!.files)).toEqual(["lib/big.ts"]);
  });

  test("wide impact uses a quarter of all files", () => {
    // 9 files -> at least 3 affected. lib/x reaches b and a; lib/y reaches x, b, a.
    expect(paths(checks["wide-impact"]!.files)).toContain("lib/y.ts");
    expect(paths(checks["wide-impact"]!.files)).not.toContain("lib/x.ts");
  });

  test("every check explains its rule and a suggestion", () => {
    for (const c of codeChecks(ix)) {
      expect(c.rule.length).toBeGreaterThan(5);
      expect(c.action.length).toBeGreaterThan(5);
    }
  });
});
