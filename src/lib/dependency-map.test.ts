import { describe, expect, test } from "bun:test";
import {
  checkNewRelation,
  edgeLanes,
  edgePath,
  focusLinks,
  layoutGroupedMap,
  MAP_WIDTH,
  neighbourhood,
  relationSentence,
  type MapEdge,
} from "./dependency-map";
import type { RadarItem } from "./radar-types";

const item = (id: string, quadrant: string, ring: RadarItem["ring"]): RadarItem =>
  ({ id, name: id.toUpperCase(), quadrant, ring }) as RadarItem;
const quadrants = [
  { id: "platforms", label: "Platforms" },
  { id: "tools", label: "Tools" },
  { id: "data", label: "Data" },
];
const edge = (source: string, target: string, type: MapEdge["type"]): MapEdge => ({
  source,
  target,
  type,
  note: "",
});

describe("layoutGroupedMap", () => {
  const items = [
    item("b", "tools", "hold"),
    item("a", "tools", "adopt"),
    item("c", "platforms", "trial"),
    item("d", "data", "assess"),
  ];
  const map = layoutGroupedMap(items, quadrants);

  test("one box per non-empty quadrant, cards inside their box", () => {
    expect(map.groups.map((g) => g.id)).toEqual(["platforms", "tools", "data"]);
    for (const n of map.nodes) {
      const g = map.groups.find((x) => x.id === n.quadrant)!;
      expect(n.x).toBeGreaterThanOrEqual(g.x);
      expect(n.x + n.w).toBeLessThanOrEqual(g.x + g.w + 0.001);
      expect(n.y + n.h).toBeLessThanOrEqual(g.y + g.h);
    }
  });

  test("cards are ordered by ring then name, and stay within the drawing width", () => {
    const tools = map.nodes.filter((n) => n.quadrant === "tools");
    expect(tools.map((n) => n.id)).toEqual(["a", "b"]);
    expect(Math.max(...map.groups.map((g) => g.x + g.w))).toBeLessThanOrEqual(MAP_WIDTH);
  });

  test("two boxes share a row on wide screens, one per row on narrow screens", () => {
    expect(map.groups[0]!.y).toBe(map.groups[1]!.y);
    const narrow = layoutGroupedMap(items, quadrants, 1);
    expect(narrow.groups[1]!.y).toBeGreaterThan(narrow.groups[0]!.y);
    expect(narrow.height).toBeGreaterThan(map.height);
  });

  test("technologies in an unknown quadrant are not lost", () => {
    const m = layoutGroupedMap([item("x", "mystery", "adopt")], quadrants);
    expect(m.nodes.map((n) => n.id)).toEqual(["x"]);
    expect(m.groups[0]!.label).toBe("Other");
  });
});

describe("edges", () => {
  test("a path leaves the facing side of each card", () => {
    const { d } = edgePath({ x: 0, y: 0, w: 100, h: 30 }, { x: 300, y: 0, w: 100, h: 30 });
    expect(d.startsWith("M100,15 ")).toBe(true);
    expect(d.endsWith(" 300,15")).toBe(true);
  });

  test("parallel links between the same pair get different lanes", () => {
    const lanes = edgeLanes([
      edge("a", "b", "depends_on"),
      edge("b", "a", "alternative_to"),
      edge("a", "c", "depends_on"),
    ]);
    expect(lanes[0]).toBe(0);
    expect(lanes[1]).not.toBe(0);
    expect(lanes[2]).toBe(0);
  });

  test("neighbourhood holds the technology and its direct links only", () => {
    const edges = [
      edge("a", "b", "depends_on"),
      edge("c", "a", "replaces"),
      edge("c", "d", "part_of"),
    ];
    expect([...neighbourhood("a", edges)].sort()).toEqual(["a", "b", "c"]);
  });
});

describe("focusLinks", () => {
  test("splits uses, used by and related, worded from the focused technology", () => {
    const edges = [
      edge("argo", "docker", "depends_on"),
      edge("backstage", "argo", "built_on"),
      edge("argo", "flux", "alternative_to"),
      edge("argo", "jenkins", "replaces"),
      edge("other", "x", "depends_on"),
    ];
    const f = focusLinks("argo", edges);
    expect(f.uses.map((l) => [l.other, l.label])).toEqual([["docker", "depends on"]]);
    expect(f.usedBy.map((l) => [l.other, l.label])).toEqual([["backstage", "foundation for"]]);
    expect(f.related.map((l) => [l.other, l.label])).toEqual([
      ["flux", "alternative to"],
      ["jenkins", "replaces"],
    ]);
    expect(focusLinks("jenkins", edges).related[0]!.label).toBe("replaced by");
  });
});

describe("checkNewRelation", () => {
  const edges = [
    edge("a", "b", "depends_on"),
    edge("b", "c", "built_on"),
    edge("x", "y", "alternative_to"),
  ];

  test("blocks missing, self and duplicate links", () => {
    expect(checkNewRelation("", "b", "depends_on", edges).error).toBeDefined();
    expect(checkNewRelation("a", "a", "depends_on", edges).error).toContain("itself");
    expect(checkNewRelation("a", "b", "depends_on", edges).error).toContain("already");
    expect(checkNewRelation("y", "x", "alternative_to", edges).error).toContain("already");
    expect(checkNewRelation("b", "a", "depends_on", edges).error).toBeUndefined();
  });

  test("warns, without blocking, when a chain link would close a loop", () => {
    const r = checkNewRelation("c", "a", "part_of", edges);
    expect(r.error).toBeUndefined();
    expect(r.warning).toContain("loop");
    expect(checkNewRelation("c", "a", "integrates_with", edges)).toEqual({});
  });

  test("caps a technology at 50 stored relationships", () => {
    const many = Array.from({ length: 50 }, (_, i) => edge("a", `t${i}`, "integrates_with"));
    expect(checkNewRelation("a", "z", "depends_on", many).error).toContain("at most 50");
  });

  test("warns when linking two technologies marked as conflicting", () => {
    const r = checkNewRelation("p", "q", "integrates_with", [edge("q", "p", "conflicts_with")]);
    expect(r.warning).toContain("conflicting");
  });
});

test("relationSentence reads naturally", () => {
  expect(relationSentence("Argo CD", "built_on", "Kubernetes")).toBe(
    "Argo CD is built on Kubernetes",
  );
});
