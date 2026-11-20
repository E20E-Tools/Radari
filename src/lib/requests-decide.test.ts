import { describe, expect, test } from "bun:test";
import { changedFields, decideSchema, latestReturn, requestStats } from "./requests";
import type { TechnologyRequest } from "./technology-requests";

const base = {
  id: "00000000-0000-4000-8000-000000000001",
  user_id: "u",
  kind: "add",
  item_id: null,
  payload: {
    name: "Kafka",
    requesterName: "A",
    department: "D",
    ring: "assess",
    quadrant: "data",
    description: "d",
    opportunities: "o",
    reason: "r",
  },
  status: "pending",
  created_at: "2026-11-01T00:00:00Z",
  updated_at: "2026-11-01T00:00:00Z",
  conversation: [],
  stage: "triage",
  financial_required: false,
  revision: 1,
  round: 1,
  stage_due_at: null,
  decided_at: null,
  published_at: null,
  published_by: null,
} as unknown as TechnologyRequest;
const req = (o: Partial<TechnologyRequest>) => ({ ...base, ...o }) as TechnologyRequest;

describe("request decisions V2", () => {
  test("changedFields keeps only real, allowed changes", () => {
    expect(changedFields(base, { ring: "trial", name: "Kafka ", description: "" })).toEqual({
      ring: "trial",
    });
    expect(changedFields(req({ kind: "move" }), { name: "X", ring: "hold" })).toEqual({
      ring: "hold",
    });
    expect(changedFields(req({ kind: "remove" }), { ring: "hold" })).toEqual({});
  });

  test("schema needs at least one change for approve with changes", () => {
    const ok = decideSchema.safeParse({
      action: "approve_changes",
      id: base.id,
      revision: 1,
      reason: "",
      changes: { ring: "trial" },
    });
    expect(ok.success).toBe(true);
    expect(decideSchema.safeParse({ ...ok.data, changes: {} } as unknown).success).toBe(false);
  });

  test("latestReturn shows the newest missing list only while needs info", () => {
    const conversation = [
      { author: "admin", action: "needs_info", message: "old", date: "1", missing: ["A"] },
      { author: "admin", action: "needs_info", message: "new", date: "2", missing: ["B", "C"] },
    ];
    expect(latestReturn(req({ status: "needs_info", conversation }))?.missing).toEqual(["B", "C"]);
    expect(latestReturn(req({ status: "pending", conversation }))).toBeNull();
  });

  test("requestStats counts statuses, kinds, approval rate and median days", () => {
    const now = new Date("2026-11-20T00:00:00Z");
    const s = requestStats(
      [
        req({}),
        req({ status: "needs_info" }),
        req({ status: "approved", decided_at: "2026-11-03T00:00:00Z", published_at: "x" }),
        req({ status: "rejected", decided_at: "2026-11-05T00:00:00Z", kind: "move" }),
        req({ stage_due_at: "2026-11-10T00:00:00Z" }),
      ],
      now,
    );
    expect(s).toMatchObject({
      total: 5,
      awaiting: 2,
      returned: 1,
      approved: 1,
      applied: 1,
      rejected: 1,
      overdue: 1,
      approvalRate: 50,
      medianDays: 2,
    });
    expect(s.byKind).toEqual({ add: 4, move: 1, edit: 0, remove: 0 });
    expect(s.months.at(-1)).toEqual({ key: "2026-11", count: 5 });
  });
});
