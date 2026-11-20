import { expect, test } from "bun:test";
import {
  firstWorkingDay,
  isEvaluationStale,
  reminderKey,
  resolveReminderRecipients,
  riyadhDate,
  validateStaleDays,
  type ReminderPerson,
} from "./evaluation-reminder";
const people: ReminderPerson[] = [
  { id: "owner", role: "viewer", suspended: false, quadrants: [] },
  { id: "editor", role: "editor", suspended: false, quadrants: ["tools"] },
  { id: "admin", role: "admin", suspended: false, quadrants: [] },
  { id: "suspended", role: "editor", suspended: true, quadrants: ["tools"] },
];
test("recorded owner takes precedence", () =>
  expect(resolveReminderRecipients("owner", "tools", people)).toEqual(["owner"]));
test("otherwise scoped editors receive the digest", () =>
  expect(resolveReminderRecipients(null, "tools", people)).toEqual(["editor"]));
test("otherwise admins receive the digest", () =>
  expect(resolveReminderRecipients(null, "data", people)).toEqual(["admin"]));
test("never reroute a suspended owner's items", () =>
  expect(resolveReminderRecipients("suspended", "tools", people)).toEqual([]));
test("default inactivity threshold is 180 days", () => {
  expect(isEvaluationStale(null, "2026-05-18", "2026-11-14")).toBe(true);
  expect(isEvaluationStale(null, "2026-05-19", "2026-11-14")).toBe(false);
});
test("due today isn't overdue, past due is", () => {
  expect(isEvaluationStale("2026-11-14", null, "2026-11-14")).toBe(false);
  expect(isEvaluationStale("2026-11-13", null, "2026-11-14")).toBe(true);
});
test("threshold accepts only integers from 30 through 730", () => {
  expect(validateStaleDays(30)).toBe(true);
  expect(validateStaleDays(730)).toBe(true);
  for (const n of [29, 731, 30.5, NaN]) expect(validateStaleDays(n)).toBe(false);
});
test("unknown baseline is not invented", () =>
  expect(isEvaluationStale(null, null, "2026-11-14")).toBe(false));
test("dedupe is per account and month", () => {
  expect(reminderKey("a", "2026-11")).toBe("evaluation:2026-11:a");
  expect(reminderKey("b", "2026-11")).not.toBe(reminderKey("a", "2026-11"));
  expect(reminderKey("a", "2026-12")).not.toBe(reminderKey("a", "2026-11"));
});
test("Saudi weekend Friday Saturday and Riyadh timezone", () => {
  expect(firstWorkingDay("2027-01")).toBe("2027-01-03");
  expect(firstWorkingDay("2026-11")).toBe("2026-11-01");
  expect(riyadhDate(new Date("2026-10-31T22:00:00Z"))).toBe("2026-11-01");
});
