import { describe, expect, test } from "bun:test";
import { VIEW_PAGE_SIZE, VIEW_ROW_CAP, loadVisibleRows, type ViewRowsClient } from "./ai-view-rows";

// Review 2026-11-27 M4: a failed read must never look like a complete answer, and an error on the
// role holders' table must never silently swap in the public mirror.
type Table = "radar_items" | "radar_items_public";
type Page = { data: unknown[] | null; error: unknown } | "throw";
const row = (id: string) => ({ id, data: { id, name: id.toUpperCase(), quadrant: "tools" } });
const rows = (prefix: string, n: number) =>
  Array.from({ length: n }, (_, i) => row(`${prefix}${i}`));

function fakeClient(
  pages: Partial<Record<Table, Page[]>>,
  config: { data: unknown; error: unknown } | "throw" = {
    data: [{ key: "categories", value: [{ id: "tools", name: "Tools" }] }],
    error: null,
  },
) {
  const calls: { table: Table; from: number; to: number }[] = [];
  const client: ViewRowsClient = {
    from: (table) => ({
      select: () => ({
        order: () => ({
          range: async (from, to) => {
            calls.push({ table, from, to });
            const page = pages[table]?.[from / VIEW_PAGE_SIZE] ?? { data: [], error: null };
            if (page === "throw") throw new Error("network");
            return page;
          },
        }),
      }),
    }),
    rpc: async () => {
      if (config === "throw") throw new Error("network");
      return config;
    },
  };
  return { client, calls };
}
const ok = (data: unknown[]) => ({ data, error: null });
const fail = { data: null, error: { message: "timeout" } };

describe("loadVisibleRows", () => {
  test("role holder: every page read, complete", async () => {
    const { client, calls } = fakeClient({
      radar_items: [ok(rows("a", VIEW_PAGE_SIZE)), ok(rows("b", 3))],
    });
    const r = await loadVisibleRows(client);
    expect(r.items).toHaveLength(VIEW_PAGE_SIZE + 3);
    expect(r.categories).toEqual([{ id: "tools", name: "Tools" }]);
    expect(r.incomplete).toBe(false);
    expect(calls.every((c) => c.table === "radar_items")).toBe(true);
  });

  test("a later page error keeps the rows read so far and marks the view incomplete", async () => {
    const { client } = fakeClient({
      radar_items: [ok(rows("a", VIEW_PAGE_SIZE)), ok(rows("b", VIEW_PAGE_SIZE)), fail],
    });
    const r = await loadVisibleRows(client);
    expect(r.items).toHaveLength(2 * VIEW_PAGE_SIZE);
    expect(r.incomplete).toBe(true);
  });

  test("an error on the first page never falls back to the public mirror", async () => {
    const { client, calls } = fakeClient({
      radar_items: [fail],
      radar_items_public: [ok(rows("p", 5))],
    });
    const r = await loadVisibleRows(client);
    expect(r.items).toEqual([]);
    expect(r.incomplete).toBe(true);
    expect(calls.some((c) => c.table === "radar_items_public")).toBe(false);
  });

  test("a thrown read counts as an error, not as an empty table", async () => {
    const { client, calls } = fakeClient({
      radar_items: ["throw"],
      radar_items_public: [ok(rows("p", 5))],
    });
    const r = await loadVisibleRows(client);
    expect(r.incomplete).toBe(true);
    expect(calls.some((c) => c.table === "radar_items_public")).toBe(false);
  });

  test("a real empty result (not a role holder) uses the public mirror, complete", async () => {
    const { client } = fakeClient({
      radar_items: [ok([])],
      radar_items_public: [ok(rows("p", 5))],
    });
    const r = await loadVisibleRows(client);
    expect(r.items.map((i) => i.id)).toEqual(["p0", "p1", "p2", "p3", "p4"]);
    expect(r.incomplete).toBe(false);
  });

  test("a public mirror error is reported too", async () => {
    const { client } = fakeClient({
      radar_items: [ok([])],
      radar_items_public: [ok(rows("p", VIEW_PAGE_SIZE)), fail],
    });
    const r = await loadVisibleRows(client);
    expect(r.items).toHaveLength(VIEW_PAGE_SIZE);
    expect(r.incomplete).toBe(true);
  });

  test("a failed settings read (quadrant names) marks the view incomplete", async () => {
    for (const config of [{ data: null, error: { message: "x" } }, "throw" as const]) {
      const { client } = fakeClient({ radar_items: [ok(rows("a", 2))] }, config);
      const r = await loadVisibleRows(client);
      expect(r.items).toHaveLength(2);
      expect(r.categories).toEqual([]);
      expect(r.incomplete).toBe(true);
    }
  });

  test("reaching the row cap is reported, since more rows may exist", async () => {
    const full = Array.from({ length: VIEW_ROW_CAP / VIEW_PAGE_SIZE }, (_, i) =>
      ok(rows(`c${i}-`, VIEW_PAGE_SIZE)),
    );
    const { client } = fakeClient({ radar_items: full });
    const r = await loadVisibleRows(client);
    expect(r.items).toHaveLength(VIEW_ROW_CAP);
    expect(r.incomplete).toBe(true);
  });

  test("rows without a usable name are skipped without affecting completeness", async () => {
    const { client } = fakeClient({
      radar_items: [ok([row("a"), { id: "x", data: null }, { id: "y", data: { name: 5 } }, null])],
    });
    const r = await loadVisibleRows(client);
    expect(r.items.map((i) => i.id)).toEqual(["a"]);
    expect(r.incomplete).toBe(false);
  });
});
