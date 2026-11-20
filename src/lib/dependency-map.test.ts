import { expect, test } from "bun:test";
import {
  DEPENDENCY_CENTER,
  dependencyEdgeLayout,
  dependencyOrbitRadius,
  edgeEndpoints,
  fitDependencyMap,
  layoutDependencyMap,
  nodeLabelAnchor,
} from "./dependency-map";
import type { RadarItem } from "./radar-types";

test("dependency arrows terminate outside the target rather than under the node", () => {
  expect(edgeEndpoints({ x: 0, y: 0 }, { x: 100, y: 0 })).toEqual({ x1: 17, y1: 0, x2: 82, y2: 0 });
  expect(edgeEndpoints({ x: 0, y: 0 }, { x: 0, y: 0 })).toBeNull();
});

test("multiple and reciprocal relationships retain distinct directed paths and labels", () => {
  const nodes = layoutDependencyMap(
    [
      { id: "a", name: "Docker", ring: "adopt" } as RadarItem,
      { id: "b", name: "Terraform", ring: "trial" } as RadarItem,
    ],
    [],
  );
  const edges = dependencyEdgeLayout(
    nodes,
    [
      { source: "a", target: "b", type: "depends_on", note: "" },
      { source: "a", target: "b", type: "integrates_with", note: "" },
      { source: "b", target: "a", type: "replaces", note: "" },
    ],
    18,
  );
  expect(edges).toHaveLength(3);
  expect(new Set(edges.map((edge) => edge.path)).size).toBe(3);
  expect(new Set(edges.map((edge) => `${edge.label.x}:${edge.label.y}`)).size).toBe(3);
});

test("every technology shares one orbit, grouped by ring, independent of input order", () => {
  const items = ["hold", "adopt", "trial", "assess"].map(
    (ring, i) => ({ id: String(i), ring, name: `Technology ${i}` }) as RadarItem,
  );
  const nodes = layoutDependencyMap(items, [
    { source: "0", target: "3", type: "depends_on", note: "" },
  ]);
  const radius = dependencyOrbitRadius(nodes.length);
  for (const node of nodes) {
    expect(Math.hypot(node.x - DEPENDENCY_CENTER.x, node.y - DEPENDENCY_CENTER.y)).toBeCloseTo(
      radius,
      6,
    );
  }
  expect(nodes.map((n) => n.ring)).toEqual(["adopt", "trial", "assess", "hold"]);
  expect(nodes).toEqual(layoutDependencyMap(items.slice().reverse(), []));
});

test("labels sit outside the orbit and point away from the circle", () => {
  const nodes = layoutDependencyMap(
    ["adopt", "trial", "assess", "hold"].map(
      (ring, i) => ({ id: String(i), ring, name: `Technology ${i}` }) as RadarItem,
    ),
    [],
  );
  for (const n of nodes) {
    const label = nodeLabelAnchor(n, 12);
    const nodeRadius = Math.hypot(n.x - DEPENDENCY_CENTER.x, n.y - DEPENDENCY_CENTER.y);
    const labelRadius = Math.hypot(label.x - DEPENDENCY_CENTER.x, label.y - DEPENDENCY_CENTER.y);
    expect(labelRadius).toBeGreaterThan(nodeRadius);
    expect(label.anchor).toBe(n.x >= DEPENDENCY_CENTER.x ? "start" : "end");
  }
});

test("all real-layout nodes and their labels fit the initial viewport", () => {
  const items = Array.from(
    { length: 24 },
    (_, i) =>
      ({ id: String(i), name: `Technology ${i}`, ring: "adopt", quadrant: "tools" }) as RadarItem,
  );
  const nodes = layoutDependencyMap(items, []);
  const view = fitDependencyMap(nodes);
  for (const n of nodes) {
    const label = nodeLabelAnchor(n, 12);
    for (const p of [n, label]) {
      expect((p.x - 90) * view.k + view.x).toBeGreaterThanOrEqual(0);
      expect((p.x + 90) * view.k + view.x).toBeLessThanOrEqual(900);
      expect((p.y - 16) * view.k + view.y).toBeGreaterThanOrEqual(0);
      expect((p.y + 16) * view.k + view.y).toBeLessThanOrEqual(560);
    }
    for (const other of nodes)
      if (n.id !== other.id) expect(Math.hypot(n.x - other.x, n.y - other.y)).toBeGreaterThan(30);
  }
});
