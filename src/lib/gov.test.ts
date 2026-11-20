import { describe, expect, test } from "bun:test";
import {
  actionState,
  allowedOutcomes,
  decisionProgress,
  dependentsOf,
  dueState,
  govErrorText,
  latestDecisionByItem,
  metricValue,
  needsImpactCheck,
  parseMetrics,
  quarterOf,
  quarterRange,
  recentQuarters,
  requirementsProgress,
  stepIndex,
  tallyText,
  targetProgress,
  type GovDecision,
  type Tally,
} from "./gov";

const tally = (o: Partial<Tally>): Tally => ({
  voters: 5,
  quorum: 3,
  for: 0,
  against: 0,
  abstain: 0,
  quorum_met: false,
  passed: false,
  rule: "simple",
  ...o,
});

describe("requirements and due dates", () => {
  test("progress counts done requirements; no requirements is complete", () => {
    expect(
      requirementsProgress([
        { key: "a", label: "A", done: true },
        { key: "b", label: "B", done: false },
      ]),
    ).toEqual({
      done: 1,
      total: 2,
      pct: 50,
      complete: false,
    });
    expect(requirementsProgress([]).complete).toBe(true);
    expect(requirementsProgress(null).pct).toBe(100);
  });

  test("due state: late, soon (3 days), ok, closed", () => {
    const now = new Date("2026-11-20T12:00:00Z");
    expect(dueState({ due_at: "2026-11-19T12:00:00Z", status: "in_review" }, now)).toBe("late");
    expect(dueState({ due_at: "2026-11-22T12:00:00Z", status: "scheduled" }, now)).toBe("soon");
    expect(dueState({ due_at: "2026-12-20T12:00:00Z", status: "submitted" }, now)).toBe("ok");
    expect(dueState({ due_at: "2026-11-01T12:00:00Z", status: "decided" }, now)).toBe("closed");
  });

  test("meeting steps are ordered", () => {
    expect(stepIndex("planned")).toBe(0);
    expect(stepIndex("closed")).toBe(4);
  });
});

describe("votes", () => {
  test("allowed outcomes follow quorum and result", () => {
    expect(allowedOutcomes(null)).toEqual(["deferred", "changes_requested"]);
    expect(allowedOutcomes(tally({ for: 1 }))).toEqual(["deferred", "changes_requested"]);
    expect(allowedOutcomes(tally({ for: 3, quorum_met: true, passed: true }))).toContain(
      "approved",
    );
    expect(allowedOutcomes(tally({ for: 1, against: 2, quorum_met: true }))).toEqual([
      "rejected",
      "deferred",
      "changes_requested",
    ]);
  });

  test("tally text explains quorum", () => {
    expect(tallyText(tally({ for: 2, against: 1, quorum_met: true, passed: true }))).toBe(
      "2 for · 1 against · 0 abstain — 3 of 3 needed for quorum (5 eligible), passes",
    );
    expect(tallyText(tally({ quorum: null, voters: 0 }))).toContain("no eligible voters");
  });

  test("latest decision per item wins", () => {
    const d = (id: string, item: string, at: string) =>
      ({ id, item_id: item, decided_at: at }) as GovDecision;
    const m = latestDecisionByItem([
      d("1", "a", "2026-01-01"),
      d("2", "a", "2026-02-01"),
      d("3", "b", "2026-01-05"),
    ]);
    expect(m.get("a")?.id).toBe("2");
    expect(m.get("b")?.id).toBe("3");
  });
});

describe("execution", () => {
  test("action state", () => {
    const today = "2026-11-20";
    expect(actionState({ status: "done", due_on: "2026-01-01" }, today)).toBe("done");
    expect(actionState({ status: "open", due_on: "2026-11-19" }, today)).toBe("late");
    expect(actionState({ status: "in_progress", due_on: "2026-11-25" }, today)).toBe("due_soon");
    expect(actionState({ status: "open", due_on: null }, today)).toBe("on_track");
  });

  test("decision progress averages live actions; done counts as 100", () => {
    expect(decisionProgress([])).toBeNull();
    expect(
      decisionProgress([
        { status: "done", progress: 40 },
        { status: "in_progress", progress: 50 },
        { status: "cancelled", progress: 0 },
      ]),
    ).toBe(75);
  });
});

describe("metrics and targets", () => {
  const m = parseMetrics({
    decisions: 4,
    decided_on_time: 3,
    avg_lead_days: "6.5",
    actions_total: 10,
    actions_done: 4,
    actions_done_on_time: 2,
    impact_reviewed: 0,
    by_month: [{ month: "2026-11", decisions: 4 }],
  });

  test("parse fills defaults and numbers", () => {
    expect(m.waiting).toBe(0);
    expect(m.avg_lead_days).toBe(6.5);
    expect(m.by_month).toEqual([{ month: "2026-11", decisions: 4 }]);
    expect(parseMetrics(null).members).toEqual([]);
  });

  test("metric values; no data stays null", () => {
    expect(metricValue(m, "decisions_on_time")).toBe(75);
    expect(metricValue(m, "execution_rate")).toBe(40);
    expect(metricValue(m, "actions_on_time")).toBe(50);
    expect(metricValue(m, "impact_achieved")).toBeNull();
    expect(metricValue(m, "manual", 12)).toBe(12);
  });

  test("target progress: higher and lower is better", () => {
    expect(targetProgress("execution_rate", 80, 40)).toEqual({ pct: 50, state: "behind" });
    expect(targetProgress("execution_rate", 80, 90)).toEqual({ pct: 100, state: "met" });
    expect(targetProgress("decision_lead_time", 10, 12)).toEqual({ pct: 83, state: "close" });
    expect(targetProgress("decision_lead_time", 10, 6.5).state).toBe("met");
    expect(targetProgress("impact_achieved", 50, null)).toEqual({ pct: null, state: "no_data" });
  });

  test("quarters", () => {
    expect(quarterOf(new Date("2026-11-20T00:00:00Z"))).toBe("2026-Q4");
    expect(quarterRange("2026-Q4")).toEqual({
      from: "2026-10-01T00:00:00.000Z",
      to: "2027-01-01T00:00:00.000Z",
    });
    expect(recentQuarters(3, new Date("2026-02-01T00:00:00Z"))).toEqual([
      "2026-Q1",
      "2025-Q4",
      "2025-Q3",
    ]);
    expect(() => quarterRange("2026-Q5")).toThrow();
  });
});

describe("impact analysis", () => {
  const edges = [
    { from: "argo", to: "k8s", type: "built_on" as const },
    { from: "helm", to: "k8s", type: "depends_on" as const },
    { from: "app", to: "argo", type: "depends_on" as const },
    { from: "nomad", to: "k8s", type: "alternative_to" as const },
    { from: "k8s", to: "app", type: "integrates_with" as const },
  ];

  test("direct and indirect dependents through chain relations only", () => {
    expect(dependentsOf("k8s", edges)).toEqual([
      { id: "argo", depth: 1, via: "built_on" },
      { id: "helm", depth: 1, via: "depends_on" },
      { id: "app", depth: 2, via: "depends_on" },
    ]);
    expect(dependentsOf("nomad", edges)).toEqual([]);
  });

  test("cycles end and the list is capped", () => {
    const loop = [
      { from: "a", to: "b", type: "depends_on" as const },
      { from: "b", to: "a", type: "depends_on" as const },
    ];
    expect(dependentsOf("a", loop)).toEqual([{ id: "b", depth: 1, via: "depends_on" }]);
    expect(dependentsOf("k8s", edges, 1)).toHaveLength(1);
  });

  test("hold and retire need an impact check", () => {
    expect(
      needsImpactCheck({ kind: "ring_move", proposed_ring: "hold", technology_id: "k8s" }),
    ).toBe(true);
    expect(needsImpactCheck({ kind: "retire", proposed_ring: null, technology_id: "k8s" })).toBe(
      true,
    );
    expect(
      needsImpactCheck({ kind: "ring_move", proposed_ring: "adopt", technology_id: "k8s" }),
    ).toBe(false);
    expect(needsImpactCheck({ kind: "retire", proposed_ring: null, technology_id: null })).toBe(
      false,
    );
  });
});

test("error text keeps database explanations", () => {
  expect(govErrorText("ERROR:  Quorum not met: 1 of 3 voting members present.")).toBe(
    "Quorum not met: 1 of 3 voting members present.",
  );
  expect(govErrorText("permission denied for table gov_items")).toBe(
    "You do not have permission for this committee action.",
  );
  expect(govErrorText("")).toContain("try again");
});
