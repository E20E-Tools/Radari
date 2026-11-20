import { expect, test } from "bun:test";
import { mapMemberStats, type MemberStatsRow } from "./member-stats";
import type { AppRole } from "./roles";

const user = (userId: string) => ({
  userId,
  email: `${userId}@example.com`,
  createdAt: "2026-01-01",
  lastSignIn: null,
  role: "editor" as AppRole,
  suspended: false,
});

test("mapMemberStats joins aggregated rows onto the page of accounts", () => {
  const stats: MemberStatsRow[] = [
    { user_id: "a", sign_ins: 3, edits: 5, questions: 2, last_activity: "2026-10-01T10:00:00Z" },
  ];
  const out = mapMemberStats([user("a"), user("b")], stats);
  expect(out[0]).toMatchObject({ userId: "a", signIns: 3, edits: 5, questions: 2 });
  expect(out[0]!.lastActivity).toBe("2026-10-01T10:00:00Z");
});

test("mapMemberStats gives zeros and null activity to accounts without rows", () => {
  const out = mapMemberStats([user("b")], []);
  expect(out[0]).toMatchObject({ signIns: 0, edits: 0, questions: 0, lastActivity: null });
});

test("mapMemberStats keeps account fields untouched", () => {
  const u = { ...user("c"), role: "admin" as AppRole, suspended: true, lastSignIn: "2026-09-01" };
  const out = mapMemberStats([u], []);
  expect(out[0]).toMatchObject({ role: "admin", suspended: true, lastSignIn: "2026-09-01" });
});
