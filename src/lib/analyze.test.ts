import { describe, expect, it } from "vitest";
import {
  analyzeNav,
  groupByMonth,
  matchesFacets,
  periodSteps,
  sankeyLayout,
  snapshotDiff,
  stepIndex,
  timelineKind,
  toggleIn,
  EMPTY_FILTER,
} from "./analyze";
import type { RadarItem } from "./radar-types";

const item = (id: string, ring: RadarItem["ring"]) => ({ id, ring }) as RadarItem;

describe("analyzeNav", () => {
  it("hides staff pages from guests/viewers and disabled features from everyone", () => {
    const all = () => true;
    expect(analyzeNav(false, all).map((p) => p.to)).toEqual([
      "/history",
      "/timeline",
      "/compare",
      "/inspector",
    ]);
    expect(analyzeNav(true, (p) => p !== "/trends").map((p) => p.to)).not.toContain("/trends");
    expect(analyzeNav(true, all)).toHaveLength(7);
  });
});

describe("matchesFacets", () => {
  const row = { text: ["Kafka", "Streaming"], quadrant: "platforms", ring: "trial" };
  it("matches everything with an empty filter", () => {
    expect(matchesFacets(row, EMPTY_FILTER)).toBe(true);
  });
  it("searches any text case-insensitively", () => {
    expect(matchesFacets(row, { ...EMPTY_FILTER, q: "stream" })).toBe(true);
    expect(matchesFacets(row, { ...EMPTY_FILTER, q: "redis" })).toBe(false);
  });
  it("requires the quadrant and ring to be among chosen chips", () => {
    expect(matchesFacets(row, { ...EMPTY_FILTER, quadrants: ["tools"] })).toBe(false);
    expect(matchesFacets(row, { ...EMPTY_FILTER, rings: ["trial", "hold"] })).toBe(true);
    expect(matchesFacets(row, { ...EMPTY_FILTER, rings: ["adopt"] })).toBe(false);
  });
  it("toggleIn adds and removes", () => {
    expect(toggleIn(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleIn(["a", "b"], "a")).toEqual(["b"]);
  });
});

describe("period stepping", () => {
  it("clamps steps at both ends", () => {
    expect(stepIndex(0, 5, -1)).toBe(0);
    expect(stepIndex(4, 5, 1)).toBe(4);
    expect(stepIndex(2, 5, 1)).toBe(3);
    expect(stepIndex(3, 0, 1)).toBe(0);
  });
  it("builds year, month and week steps oldest first, never past today", () => {
    const today = "2026-03-10";
    expect(periodSteps(2025, today, "year").map((s) => s.end)).toEqual([
      "2025-12-31",
      "2026-03-10",
    ]);
    const months = periodSteps(2026, today, "month");
    expect(months.map((s) => s.key)).toEqual(["2026-01", "2026-02", "2026-03"]);
    expect(months.at(-1)!.end).toBe(today);
    const weeks = periodSteps(2026, today, "week").filter((s) => s.key.startsWith("2026-03"));
    expect(weeks.map((s) => s.start)).toEqual(["2026-03-01", "2026-03-08"]);
    expect(weeks.at(-1)!.end).toBe(today);
  });
  it("builds quarter steps that stop at today's quarter", () => {
    const q = periodSteps(2025, "2026-05-02", "quarter");
    expect(q.map((s) => s.label)).toEqual([
      "Q1 2025",
      "Q2 2025",
      "Q3 2025",
      "Q4 2025",
      "Q1 2026",
      "Q2 2026",
    ]);
    expect(q[3]).toMatchObject({ start: "2025-10-01", end: "2025-12-31" });
    expect(q.at(-1)).toMatchObject({ start: "2026-04-01", end: "2026-05-02" });
  });
});

describe("snapshotDiff", () => {
  it("lists entered, moved and left technologies", () => {
    const d = snapshotDiff(
      [item("a", "assess"), item("b", "trial")],
      [item("a", "trial"), item("c", "adopt")],
    );
    expect(d.entered.map((i) => i.id)).toEqual(["c"]);
    expect(d.moved).toEqual([{ item: item("a", "trial"), from: "assess", to: "trial" }]);
    expect(d.left.map((i) => i.id)).toEqual(["b"]);
  });
});

describe("timeline helpers", () => {
  it("classifies history steps", () => {
    expect(timelineKind(undefined, "assess")).toBe("in");
    expect(timelineKind("assess", "trial")).toBe("up");
    expect(timelineKind("adopt", "trial")).toBe("down");
    expect(timelineKind("trial", "hold")).toBe("out");
    expect(timelineKind("trial", "trial")).toBeNull();
  });
  it("groups by month, newest first", () => {
    const g = groupByMonth([
      { date: "2026-01-05" },
      { date: "2026-02-01" },
      { date: "2026-01-20" },
    ]);
    expect(g.map((x) => x.month)).toEqual(["2026-02", "2026-01"]);
    expect(g[1]!.rows.map((r) => r.date)).toEqual(["2026-01-20", "2026-01-05"]);
  });
});

describe("sankeyLayout", () => {
  it("sizes nodes by totals on each side", () => {
    const l = sankeyLayout(
      [
        { from: "assess", to: "trial", count: 3 },
        { from: "trial", to: "adopt", count: 1 },
      ],
      100,
      0,
    );
    expect(l.total).toBe(4);
    expect(l.left.find((n) => n.ring === "assess")!.h).toBe(75);
    expect(l.right.find((n) => n.ring === "adopt")!.h).toBe(25);
    expect(l.links).toHaveLength(2);
  });
});
