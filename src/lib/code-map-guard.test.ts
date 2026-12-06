import { describe, expect, mock, test } from "bun:test";

// Own process (scripts/test-unit.ts OWN_PROCESS): replaces the admin guard and the map module.
mock.module("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
mock.module("@tanstack/react-start", () => {
  interface MockChain {
    middleware: () => MockChain;
    handler: (h: unknown) => unknown;
  }
  const chain: MockChain = { middleware: () => chain, handler: (h: unknown) => h };
  return { createServerFn: () => chain };
});
const guardCalls: string[] = [];
mock.module("./admin-guard", () => ({
  assertActiveAdmin: async (ctx: { userId: string }, target: string) => {
    guardCalls.push(target);
    if (ctx.userId !== "admin") throw new Error("Admins only");
    return {};
  },
}));
let mapLoads = 0;
mock.module("./code-map.server", () => ({
  readCodeMap: () => {
    mapLoads++;
    return { version: 1, modules: [], links: [] };
  },
}));

const { getCodeMap } = await import("./code-map.functions");
const handler = getCodeMap as unknown as (a: {
  context: { userId: string; supabase: unknown };
}) => Promise<{ map: unknown; build: string }>;

describe("getCodeMap", () => {
  test("refuses anyone who is not an active admin, before loading the map", async () => {
    await expect(handler({ context: { userId: "editor", supabase: {} } })).rejects.toThrow(
      "Admins only",
    );
    expect(guardCalls).toEqual(["code_map"]);
    expect(mapLoads).toBe(0);
  });

  test("returns the build's map to an admin", async () => {
    const view = await handler({ context: { userId: "admin", supabase: {} } });
    expect(view.map).toEqual({ version: 1, modules: [], links: [] });
    expect(typeof view.build).toBe("string");
    expect(mapLoads).toBe(1);
  });
});
