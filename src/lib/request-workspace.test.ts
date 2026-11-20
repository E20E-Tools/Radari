import { expect, test } from "bun:test";
import { workspaceDraftSchema, requestActionSchema, requestReviewLimit } from "./request-workspace";
const item = {
  id: "draft",
  name: "Docker",
  nameAr: "",
  ring: "trial",
  quadrant: "tools",
  status: "new",
  description: "Containers",
  descriptionAr: "",
  rationale: "Pilot",
  rationaleAr: "",
  tags: [],
  history: [],
  license: "Opensource",
};
const draft = {
  itemId: null,
  item,
  requesterName: "Requester",
  opportunities: "Pilot workloads",
  reason: "Pilot evaluation",
};
test("request licenses accept only Commercial and Opensource", () => {
  for (const license of ["Commercial", "Opensource"])
    expect(workspaceDraftSchema.safeParse({ ...draft, item: { ...item, license } }).success).toBe(
      true,
    );
  expect(
    workspaceDraftSchema.safeParse({ ...draft, item: { ...item, license: "MIT" } }).success,
  ).toBe(false);
});
test("request changes require a justification and revision", () => {
  expect(workspaceDraftSchema.safeParse({ ...draft, reason: "" }).success).toBe(false);
  expect(
    workspaceDraftSchema.safeParse({ ...draft, id: "00000000-0000-4000-8000-000000000001" })
      .success,
  ).toBe(false);
});
test("review action cannot publish or bypass the second Adopt review", () => {
  const action = { id: "00000000-0000-4000-8000-000000000001", revision: 1, reason: "Reviewed" };
  expect(requestActionSchema.safeParse({ ...action, action: "security_approve" }).success).toBe(
    true,
  );
  expect(requestActionSchema.safeParse({ ...action, action: "publish" }).success).toBe(false);
});
test("review maximum is six calendar months from completed review or creation", () => {
  expect(requestReviewLimit("2026-08-31T10:00:00Z")).toBe("2027-02-28");
  expect(requestReviewLimit("2026-08-31T10:00:00Z", "2026-10-01")).toBe("2027-04-01");
});
test("Strategy Objective is optional and retained when supplied", () => {
  expect(workspaceDraftSchema.parse(draft).item.strategyObjective).toBeUndefined();
  expect(
    workspaceDraftSchema.parse({ ...draft, item: { ...item, strategyObjective: "" } }).item
      .strategyObjective,
  ).toBe("");
  expect(
    workspaceDraftSchema.parse({
      ...draft,
      item: { ...item, strategyObjective: "Improve digital resilience" },
    }).item.strategyObjective,
  ).toBe("Improve digital resilience");
});
