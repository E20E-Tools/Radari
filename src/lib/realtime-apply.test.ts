import { describe, expect, test } from "bun:test";
import {
  applyItemEvent,
  BulkDetector,
  toItemEvent,
  withItemDefaults,
  type ItemMeta,
} from "./realtime-apply";
import type { RadarItem } from "./radar-types";

const item = (id: string, name = id): RadarItem => ({ id, name }) as unknown as RadarItem;
const setup = () => ({
  items: [item("a"), item("b")],
  meta: new Map<string, ItemMeta>([
    ["a", { sort: 1, updatedAt: "2026-01-01" }],
    ["b", { sort: 2, updatedAt: "2026-01-01" }],
  ]),
  revs: new Map<string, number>([
    ["a", 1],
    ["b", 1],
  ]),
});

test("toItemEvent accepts complete insert/update/delete payloads", () => {
  expect(toItemEvent({ eventType: "INSERT", new: { id: "x", data: { id: "x" } } })).toEqual({
    type: "INSERT",
    row: { id: "x", data: { id: "x" } },
  });
  expect(toItemEvent({ eventType: "DELETE", old: { id: "x" } })).toEqual({
    type: "DELETE",
    id: "x",
  });
});

test("toItemEvent returns null for incomplete payloads", () => {
  expect(toItemEvent({ eventType: "UPDATE", new: { id: "x" } })).toBeNull();
  expect(toItemEvent({ eventType: "INSERT", new: {} })).toBeNull();
  expect(toItemEvent({ eventType: "DELETE", old: {} })).toBeNull();
  expect(toItemEvent({ eventType: "TRUNCATE" })).toBeNull();
});

test("applyItemEvent inserts a new item in sort order and records its revision", () => {
  const { items, meta, revs } = setup();
  const next = applyItemEvent(items, meta, revs, {
    type: "INSERT",
    row: { id: "c", data: item("c"), sort: 2, updated_at: "2026-01-02", revision: 7 },
  });
  // Same sort as "b" but a later updated_at, so it lands after it.
  expect(next?.map((i) => i.id)).toEqual(["a", "b", "c"]);
  expect(revs.get("c")).toBe(7);
});

test("applyItemEvent updates an existing item in place", () => {
  const { items, meta, revs } = setup();
  const next = applyItemEvent(items, meta, revs, {
    type: "UPDATE",
    row: { id: "a", data: item("a", "renamed"), sort: 1, updated_at: "2026-01-03", revision: 2 },
  });
  expect(next?.find((i) => i.id === "a")?.name).toBe("renamed");
  expect(next?.map((i) => i.id)).toEqual(["a", "b"]);
  expect(revs.get("a")).toBe(2);
});

test("applyItemEvent re-sorts when a sort value changes", () => {
  const { items, meta, revs } = setup();
  const next = applyItemEvent(items, meta, revs, {
    type: "UPDATE",
    row: { id: "a", data: item("a"), sort: 5, updated_at: "2026-01-03" },
  });
  expect(next?.map((i) => i.id)).toEqual(["b", "a"]);
});

test("applyItemEvent deletes by id and drops its revision", () => {
  const { items, meta, revs } = setup();
  const next = applyItemEvent(items, meta, revs, { type: "DELETE", id: "a" });
  expect(next?.map((i) => i.id)).toEqual(["b"]);
  expect(revs.has("a")).toBe(false);
  expect(meta.has("a")).toBe(false);
});

test("BulkDetector flags more than 20 events within 500 ms", () => {
  let now = 1000;
  const d = new BulkDetector(20, 500, () => now);
  for (let i = 0; i < 20; i++) expect(d.record()).toBe(false);
  expect(d.record()).toBe(true);
  now = 2000; // window slides: old events expire
  expect(d.record()).toBe(false);
});

describe("stored rows missing list fields", () => {
  test("a technology stored without tags gets an empty tag list", () => {
    const item = withItemDefaults({ id: "x", name: "X" } as never);
    expect(item.tags).toEqual([]);
  });
  test("existing tags are kept as-is", () => {
    const original = { id: "x", name: "X", tags: ["a"], history: [] } as never;
    expect(withItemDefaults(original)).toBe(original);
    expect(withItemDefaults({ id: "x", name: "X", tags: ["a"] } as never).tags).toEqual(["a"]);
  });
});

test("withItemDefaults fills missing tags and history so lists and reports never crash", async () => {
  const { withItemDefaults } = await import("./realtime-apply");
  const fixed = withItemDefaults({ id: "x", name: "X" } as never);
  expect(fixed.tags).toEqual([]);
  expect(fixed.history).toEqual([]);
  const whole = { id: "y", name: "Y", tags: ["a"], history: [] } as never;
  expect(withItemDefaults(whole)).toBe(whole);
});
