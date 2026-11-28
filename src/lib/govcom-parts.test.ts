import { expect, test } from "bun:test";
import {
  DEFAULT_GOVCOM_PARTS,
  actionTimeline,
  decisionsByQuarter,
  initials,
  parseGovcomParts,
  quarterOfDate,
} from "./govcom-parts";
import type { GovAction, GovDecision, GovItem } from "./gov";

test("missing or invalid values fall back to today's views; valid ones are kept", () => {
  expect(parseGovcomParts(undefined)).toEqual(DEFAULT_GOVCOM_PARTS);
  expect(parseGovcomParts({ team: "grid", targets: 2, decisionQuarters: "yes" })).toEqual(
    DEFAULT_GOVCOM_PARTS,
  );
  expect(
    parseGovcomParts({
      meetingSteps: "track",
      attendance: "faces",
      team: "cards",
      execution: "timeline",
      targets: "rings",
      minutes: "formatted",
      decisionQuarters: true,
    }),
  ).toEqual({
    meetingSteps: "track",
    attendance: "faces",
    team: "cards",
    execution: "timeline",
    targets: "rings",
    minutes: "formatted",
    decisionQuarters: true,
  });
});

test("initials use the first and last word", () => {
  expect(initials("Lina Al Saud")).toBe("LS");
  expect(initials(" omar ")).toBe("O");
  expect(initials("")).toBe("?");
});

const act = (id: string, created: string, due: string | null): GovAction =>
  ({ id, created_at: created, due_on: due, title: id, status: "open", progress: 0 }) as GovAction;

test("timeline places bars in one window that includes today", () => {
  const t = actionTimeline(
    [
      act("a", "2026-11-01T08:00:00Z", "2026-11-11"),
      act("b", "2026-11-06T08:00:00Z", "2026-11-21"),
      act("c", "2026-11-02", null),
    ],
    "2026-11-16",
  );
  expect(t.from).toBe("2026-11-01");
  expect(t.to).toBe("2026-11-21");
  expect(t.today).toBe(75);
  expect(t.rows.map((r) => r.bar)).toEqual([{ left: 0, width: 50 }, { left: 25, width: 75 }, null]);
});

test("timeline with no dated actions still has a window around today", () => {
  const t = actionTimeline([act("c", "2026-11-02", null)], "2026-11-16");
  expect(t.today).toBe(0);
  expect(t.rows[0]?.bar).toBeNull();
});

test("decisions group by quarter, newest first, capped", () => {
  expect(quarterOfDate("2026-11-28")).toBe("2026-Q4");
  expect(quarterOfDate("2026-01-02")).toBe("2026-Q1");
  const d = (id: string, at: string, item: string) =>
    ({ id, decided_at: at, item_id: item, outcome: "approved" }) as GovDecision;
  const items = [
    { id: "i1", title: "Kafka" },
    { id: "i2", title: "Argo" },
  ] as GovItem[];
  const q = decisionsByQuarter(
    [
      d("1", "2026-05-01", "i1"),
      d("2", "2026-11-02", "i2"),
      d("3", "2026-10-10", "i1"),
      d("4", "2025-02-01", "i1"),
    ],
    items,
    2,
  );
  expect(q.map((x) => [x.quarter, x.rows.map((r) => r.decision.id)])).toEqual([
    ["2026-Q4", ["2", "3"]],
    ["2026-Q2", ["1"]],
  ]);
  expect(q[0]?.rows[0]?.item?.title).toBe("Argo");
});
