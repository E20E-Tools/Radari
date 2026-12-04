import { describe, expect, test } from "bun:test";
import { loadAssistantItems } from "./assistant-facts.server";

type Result = { data: unknown; error: { message: string } | null };
/** Minimal stand-in for the caller's Supabase client: every query resolves to a fixed result per table. */
function fakeClient(tables: Record<string, Result>, rpc: Result = { data: [], error: null }) {
  const calls: string[] = [];
  const query = (table: string) => {
    calls.push(table);
    const result = tables[table] ?? { data: null, error: { message: "permission denied" } };
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "limit", "order", "eq", "range"]) chain[m] = () => chain;
    chain["then"] = (ok: (r: Result) => unknown) => Promise.resolve(result).then(ok);
    return chain;
  };
  return {
    calls,
    client: { from: query, rpc: () => Promise.resolve(rpc) } as never,
  };
}

const item = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  updated_at: "2026-11-18T00:00:00Z",
  data: { name: id.toUpperCase(), ring: "adopt", quadrant: "tools", tags: [], ...extra },
});

describe("loadAssistantItems", () => {
  test("role holders get full details with stewardship facts", async () => {
    const { client } = fakeClient({
      radar_items: { data: [item("pg", { techChampion: "Omar" })], error: null },
      technology_stewardship: {
        data: [{ item_id: "pg", owner_team: "Data", next_review: "2027-01-01" }],
        error: null,
      },
    });
    const items = await loadAssistantItems(client, "2026-11-20");
    expect(items?.[0]?.facts).toMatchObject({
      champion: "Omar",
      ownerTeam: "Data",
      nextReview: "2027-01-01",
    });
  });

  test("falls back to the public projection when full details are not readable", async () => {
    const { client, calls } = fakeClient({
      radar_items: { data: null, error: { message: "permission denied" } },
      radar_items_public: { data: [item("go")], error: null },
    });
    const items = await loadAssistantItems(client, "2026-11-20");
    expect(calls).toContain("radar_items_public");
    expect(items?.map((i) => i.id)).toEqual(["go"]);
    // Denied optional sources simply add nothing.
    expect(items?.[0]?.facts?.ownerTeam).toBeUndefined();
  });

  test("returns null only when not even the public radar is readable", async () => {
    const { client } = fakeClient({});
    expect(await loadAssistantItems(client, "2026-11-20")).toBeNull();
  });
});
