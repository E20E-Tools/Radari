import { expect, test } from "bun:test";
import { linksFor, publicRadarLinks, radarLinks, relationPath } from "./radar-relations";

test("stored rows become unique links, merging legacy dependencies and skipping self links", () => {
  const links = radarLinks([
    {
      item_id: "a",
      dependencies: ["b", "a"],
      relations: [
        { target: "b", type: "depends_on", note: "" },
        { target: "c", type: "replaces", note: "" },
      ],
    },
    { item_id: "d", relations: [{ target: "a", type: "integrates_with", note: "" }] },
  ]);
  expect(links).toEqual([
    { source: "a", target: "b", type: "depends_on" },
    { source: "a", target: "c", type: "replaces" },
    { source: "d", target: "a", type: "integrates_with" },
  ]);
});

test("hovering shows both outgoing and incoming links, only to technologies on the radar", () => {
  const links = radarLinks([
    { item_id: "a", relations: [{ target: "b", type: "depends_on", note: "" }] },
    { item_id: "c", relations: [{ target: "a", type: "replaces", note: "" }] },
    { item_id: "a", relations: [{ target: "hidden", type: "depends_on", note: "" }] },
  ]);
  const shown = linksFor(links, "a", new Set(["a", "b", "c"]));
  expect(shown.map((l) => [l.other, l.direction, l.type])).toEqual([
    ["b", "out", "depends_on"],
    ["c", "in", "replaces"],
  ]);
});

test("several links between the same two technologies get separate lanes", () => {
  const links = radarLinks([
    {
      item_id: "a",
      relations: [
        { target: "b", type: "depends_on", note: "" },
        { target: "b", type: "integrates_with", note: "" },
      ],
    },
  ]);
  expect(linksFor(links, "a", new Set(["a", "b"])).map((l) => l.lane)).toEqual([0, 1]);
  const p0 = relationPath({ x: -100, y: 50 }, { x: 100, y: 50 }, 0);
  const p1 = relationPath({ x: -100, y: 50 }, { x: 100, y: 50 }, 1);
  expect(p0.d).not.toBe(p1.d);
});

test("lines start and end outside the technology dots and bow toward the centre", () => {
  const { d, mid } = relationPath({ x: -100, y: 100 }, { x: 100, y: 100 }, 0, 11);
  const m = d.match(/^M(-?[\d.]+),(-?[\d.]+) Q[^ ]+ (-?[\d.]+),(-?[\d.]+)$/);
  expect(m).not.toBeNull();
  const [sx, sy, ex, ey] = m!.slice(1).map(Number) as [number, number, number, number];
  expect(Math.hypot(sx + 100, sy - 100)).toBeCloseTo(11, 0);
  expect(Math.hypot(ex - 100, ey - 100)).toBeCloseTo(11, 0);
  expect(mid.y).toBeLessThan(100);
});

test("public relationship rows keep only valid, unique, non-self links", () => {
  expect(
    publicRadarLinks([
      { source: "a", target: "b", type: "depends_on" },
      { source: "a", target: "b", type: "depends_on" },
      { source: "a", target: "a", type: "replaces" },
      { source: "a", target: "c", type: "bogus" },
      { source: 1, target: "c", type: "replaces" },
      { source: "c", target: "b", type: "integrates_with" },
    ]),
  ).toEqual([
    { source: "a", target: "b", type: "depends_on" },
    { source: "c", target: "b", type: "integrates_with" },
  ]);
});
