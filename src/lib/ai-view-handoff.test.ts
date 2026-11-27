import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { hasViewHandoff, putViewHandoff, takeViewHandoff } from "./ai-view-handoff";
import { parseViewSpec } from "./ai-view-spec";

const store = new Map<string, string>();
Object.assign(globalThis, {
  sessionStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  },
});
const raw = {
  version: 1,
  kind: "dashboard",
  title: "Rings",
  description: "",
  blocks: [{ title: "Per ring", source: "technologies", display: "bar", groupBy: ["ring"] }],
};
const parsed = parseViewSpec(raw);
if (!parsed.ok) throw new Error("fixture");
const spec = parsed.spec;
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

beforeEach(() => store.clear());
afterAll(() => {
  delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
});

describe("Archy hand-off", () => {
  test("taken once by the matching screen and account", () => {
    putViewHandoff(A, { kind: "dashboard", prompt: "rings", spec }, 1000);
    expect(hasViewHandoff(A, "dashboard")).toBe(true);
    expect(hasViewHandoff(A, "report")).toBe(false);
    expect(takeViewHandoff(A, "report", 1000)).toBeNull();
    expect(takeViewHandoff(A, "dashboard", 2000)?.spec.title).toBe("Rings");
    expect(takeViewHandoff(A, "dashboard", 2000)).toBeNull();
  });
  test("another account never sees it", () => {
    putViewHandoff(A, { kind: "dashboard", prompt: "rings", spec }, 1000);
    expect(takeViewHandoff(B, "dashboard", 1000)).toBeNull();
    // A copied entry carrying another account's id is ignored and removed.
    store.set(`ai-view-handoff-v1:${B}`, store.get(`ai-view-handoff-v1:${A}`)!);
    expect(takeViewHandoff(B, "dashboard", 1000)).toBeNull();
    expect(store.has(`ai-view-handoff-v1:${B}`)).toBe(false);
  });
  test("stale, damaged or tampered entries are dropped", () => {
    putViewHandoff(A, { kind: "dashboard", prompt: "rings", spec }, 0);
    expect(takeViewHandoff(A, "dashboard", 11 * 60_000)).toBeNull();
    store.set(
      `ai-view-handoff-v1:${A}`,
      JSON.stringify({
        kind: "dashboard",
        userId: A,
        at: 1,
        spec: { ...raw, blocks: [{ sql: "drop" }] },
      }),
    );
    expect(takeViewHandoff(A, "dashboard", 2)).toBeNull();
    store.set(`ai-view-handoff-v1:${A}`, "{not json");
    expect(takeViewHandoff(A, "dashboard", 2)).toBeNull();
  });
});
