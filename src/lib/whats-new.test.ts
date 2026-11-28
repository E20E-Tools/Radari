import { expect, test } from "bun:test";
import { WHATS_NEW, hasUnseen, visibleEntries, type WhatsNewEntry } from "./whats-new";

const entries: WhatsNewEntry[] = [
  { id: "b", date: "2026-11-28", title: "Admin thing", body: "x", admins: true },
  { id: "a", date: "2026-11-20", title: "Everyone thing", body: "y" },
];

test("admin-only entries are hidden from everyone else", () => {
  expect(visibleEntries(false, entries).map((e) => e.id)).toEqual(["a"]);
  expect(visibleEntries(true, entries).map((e) => e.id)).toEqual(["b", "a"]);
});

test("unseen compares the newest visible entry with the last one seen", () => {
  expect(hasUnseen(null, false, entries)).toBe(true);
  expect(hasUnseen("a", false, entries)).toBe(false);
  expect(hasUnseen("a", true, entries)).toBe(true);
  expect(hasUnseen(null, false, [])).toBe(false);
});

test("the published list is newest first with unique ids and ISO dates", () => {
  const ids = WHATS_NEW.map((e) => e.id);
  expect(new Set(ids).size).toBe(ids.length);
  const dates = WHATS_NEW.map((e) => e.date);
  expect([...dates].sort().reverse()).toEqual(dates);
  for (const d of dates) expect(d).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});
