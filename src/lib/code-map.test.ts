import { describe, expect, test } from "bun:test";
import {
  LINK_DYNAMIC,
  LINK_TYPE_ONLY,
  areaGraph,
  byDistance,
  dependenciesOf,
  folderLabel,
  importCycles,
  impactOf,
  indexCodeMap,
  rankByImpact,
  routeLabel,
  searchModules,
  summarize,
  type CodeMap,
  type CodeModule,
} from "./code-map.shared";
import { FEATURES } from "./features";
import { MANAGE_SECTIONS, type ManageAccess } from "./manage-sections";

const mod = (path: string, extra: Partial<CodeModule> = {}): CodeModule => ({
  path,
  area: path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : ".",
  kind: "module",
  lines: 10,
  ...extra,
});

// 0 routes/a.tsx -> 1 lib/x.ts -> 2 lib/y.ts -> 3 lib/z.ts ; 4 lib/t.ts (types) ; 5 lib/lazy.ts
const map: CodeMap = {
  version: 1,
  modules: [
    mod("routes/a.tsx", { kind: "route", route: "/a" }),
    mod("lib/x.ts", { serverFns: ["getX"], tables: ["radar_items"] }),
    mod("lib/y.ts"),
    mod("lib/z.ts"),
    mod("lib/t.ts"),
    mod("components/lazy.tsx"),
  ],
  links: [
    [0, 1, 0],
    [1, 2, 0],
    [2, 3, 0],
    [3, 4, LINK_TYPE_ONLY],
    [0, 5, LINK_DYNAMIC],
    [5, 3, 0],
  ],
};
const ix = indexCodeMap(map);

describe("component map helpers", () => {
  test("impact walks importers transitively with their distance", () => {
    expect([...impactOf(ix, 3).entries()].sort()).toEqual([
      [0, 2],
      [1, 2],
      [2, 1],
      [5, 1],
    ]);
    expect(impactOf(ix, 0).size).toBe(0);
  });

  test("type-only links can be left out", () => {
    expect(impactOf(ix, 4).size).toBe(5);
    expect(impactOf(ix, 4, { includeTypeOnly: false }).size).toBe(0);
  });

  test("dependencies walk the other way", () => {
    expect([...dependenciesOf(ix, 1).keys()].sort()).toEqual([2, 3, 4]);
  });

  test("groups by distance and ranks by impact", () => {
    expect(byDistance(ix, impactOf(ix, 3))).toEqual([
      [1, [5, 2]],
      [2, [1, 0]],
    ]);
    expect(rankByImpact(ix)[0]).toEqual({ index: 4, affected: 5, direct: 1 });
  });

  test("finds load-time import cycles only", () => {
    expect(importCycles(ix)).toEqual([]);
    const cyclic = indexCodeMap({
      ...map,
      links: [...map.links, [3, 1, 0], [4, 0, LINK_TYPE_ONLY], [5, 0, LINK_DYNAMIC]],
    });
    expect(importCycles(cyclic)).toEqual([[1, 2, 3]]);
  });

  test("folder graph counts links between folders only", () => {
    const areas = areaGraph(ix);
    expect(areas.get("lib")?.usedBy).toEqual([
      { area: "components", links: 1 },
      { area: "routes", links: 1 },
    ]);
    expect(areas.get("routes")?.uses).toEqual([
      { area: "components", links: 1 },
      { area: "lib", links: 1 },
    ]);
    expect(areas.get("lib")?.modules).toEqual([1, 2, 3, 4]);
  });

  test("search matches file names, routes, server functions and tables", () => {
    expect(searchModules(ix, "lib/y")).toEqual([2]);
    expect(searchModules(ix, "y.ts")).toEqual([2, 5]);
    expect(searchModules(ix, "/a")).toContain(0);
    expect(searchModules(ix, "getx")).toEqual([1]);
    expect(searchModules(ix, "radar_items")).toEqual([1]);
    expect(searchModules(ix, "  ")).toEqual([]);
  });

  test("summary counts", () => {
    expect(summarize(ix)).toEqual({
      modules: 6,
      links: 6,
      areas: 3,
      routes: 1,
      serverFns: 1,
      tables: 1,
      packages: 0,
      cycles: 0,
    });
  });

  test("route labels drop pathless layout segments", () => {
    expect(routeLabel("/_authenticated/manage")).toBe("/manage");
    expect(routeLabel("/_authenticated/")).toBe("/");
    expect(routeLabel("/api/public/jobs/$job")).toBe("/api/public/jobs/$job");
    expect(routeLabel("/tech/$itemId")).toBe("/tech/$itemId");
  });

  test("folder labels name the src root once", () => {
    expect(folderLabel(".")).toBe("src/");
    expect(folderLabel("lib")).toBe("src/lib");
  });

  test("bad links are ignored", () => {
    const bad = indexCodeMap({
      ...map,
      links: [
        [0, 99, 0],
        [-1, 0, 0],
        [2, 2, 0],
      ],
    });
    expect(bad.uses.flat()).toEqual([]);
  });
});

describe("registration", () => {
  test("the server function is registered under the core Settings service", () => {
    const settings = FEATURES.find((f) => f.key === "settings_access");
    expect(settings?.core).toBe(true);
    expect(settings?.serverFns).toContain("getCodeMap");
  });

  test("the tab sits in System health and only admins see it", () => {
    const health = MANAGE_SECTIONS.find((s) => s.id === "health");
    const tab = health?.tabs?.find((t) => t.id === "code-map");
    expect(tab?.title).toBe("Component map");
    const access = (isAdmin: boolean): ManageAccess => ({
      signedIn: true,
      isAdmin,
      canEdit: true,
      allowed: () => true,
    });
    expect(tab?.visible?.(access(true))).toBe(true);
    expect(tab?.visible?.(access(false))).toBe(false);
  });
});
