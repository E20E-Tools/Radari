import { expect, test } from "bun:test";
import { groupProposals } from "./proposals";
import type { TechnologyRequest } from "./technology-requests";
const request = (extra: Partial<TechnologyRequest> = {}) =>
  ({
    id: "a",
    status: "pending",
    stage: "security",
    round: 2,
    stage_due_at: "2025-01-01",
    ...extra,
  }) as TechnologyRequest;
const assignment = { request_id: "a", stage: "security", reviewer_id: "me" };
const decision = {
  request_id: "a",
  stage: "security",
  round: 2,
  actor_id: "me",
  action: "approve",
};
const run = (decisions = [decision], requests = [request()]) =>
  groupProposals(requests, [assignment], decisions, "me", new Date("2025-02-01"));
test("groups open requests and excludes closed ones from all counts", () => {
  const result = run(
    [],
    [request(), request({ id: "b", status: "approved" }), request({ id: "c", status: "rejected" })],
  );
  expect(result.groups.find((g) => g.stage === "security")?.requests).toHaveLength(1);
  expect(result.mine).toHaveLength(1);
  expect(result.overdue).toHaveLength(1);
});
test("only a decision by me in this stage and round clears review", () => {
  expect(run().mine).toHaveLength(0);
  for (const override of [
    { round: 1 },
    { stage: "triage" },
    { actor_id: "other" },
    { action: "comment" },
    { action: "assign" },
  ])
    expect(run([{ ...decision, ...override }]).mine).toHaveLength(1);
});
test("assignment must match current stage and actor", () => {
  expect(
    groupProposals([request()], [{ ...assignment, stage: "triage" }], [], "me").mine,
  ).toHaveLength(0);
  expect(groupProposals([request()], [assignment], [], "other").mine).toHaveLength(0);
});
test("due dates use strict less-than; missing and invalid dates are not overdue", () => {
  expect(
    run(
      [],
      [
        request({ stage_due_at: null }),
        request({ stage_due_at: "invalid" }),
        request({ stage_due_at: "2025-02-01" }),
      ],
    ).overdue,
  ).toHaveLength(0);
  expect(run([], [request({ status: "needs_info" })]).overdue).toHaveLength(1);
});
