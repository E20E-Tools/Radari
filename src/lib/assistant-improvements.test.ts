import { describe, expect, test } from "bun:test";
import { normalizeItem, retrieve, type AssistantItem } from "./assistant-context";
import { safeStreamingText, streamWithFallback, consumeAssistantStream } from "./assistant-wire";
import { assistantStarters, nextDailyReset } from "./assistant-starters";
import type { RadarItem } from "./radar-types";

const fixture: AssistantItem[] = [
  { id: "k", name: "Kubernetes", nameAr: "كوبرنيتس", ring: "adopt", quadrant: "platforms" },
  { id: "p", name: "PostgreSQL", ring: "trial", quadrant: "data" },
  { id: "r", name: "React.js", ring: "adopt", quadrant: "languages" },
  { id: "h", name: "OldTool", ring: "hold", quadrant: "tools" },
].flatMap((raw) => {
  const item = normalizeItem(raw.id, raw as never);
  return item ? [item] : [];
});
describe("deterministic retrieval", () => {
  test.each([
    ["k8s", "k"],
    ["postgres", "p"],
    ["psql", "p"],
    ["react js", "r"],
    ["Kubernets", "k"],
    ["PostgreS QL", "p"],
  ])("%s matches %s", (q, id) => expect(retrieve(q, fixture)[0]?.id).toBe(id));
  test("hold list restricts ring", () =>
    expect(retrieve("hold items", fixture).map((i) => i.id)).toEqual(["h"]));
  test("avoid maps to hold", () =>
    expect(retrieve("what should we avoid", fixture).map((i) => i.id)).toEqual(["h"]));
  test("configured quadrant label filters", () =>
    expect(
      retrieve("What's in Platforms & Infrastructure?", fixture, 12, [
        { id: "platforms", name: "Platforms & Infrastructure" },
      ]).map((i) => i.id),
    ).toEqual(["k"]));
  test.each(["What's the weather?", "Write a cooking recipe", "Haskell", "birthday party"])(
    "unrelated %s has no evidence",
    (q) => expect(retrieve(q, fixture)).toEqual([]),
  );
  test("2000-item warm retrieval stays below 5ms", () => {
    const items = Array.from(
      { length: 2000 },
      (_, i) => ({ ...fixture[i % 4], id: String(i) }) as AssistantItem,
    );
    for (let i = 0; i < 10; i++) retrieve("postgres", items);
    const times = Array.from({ length: 10 }, () => {
      const start = performance.now();
      retrieve("postgres", items);
      return performance.now() - start;
    }).sort((a, b) => a - b);
    expect(times[4]).toBeLessThan(5);
  });
});
describe("stream safety and fallback", () => {
  test("no split citation prefix is rendered", () => {
    const answer = "Use Kubernetes [ref:k].";
    for (let i = 1; i <= answer.length; i++)
      expect(safeStreamingText(answer.slice(0, i), fixture)).not.toMatch(
        /\[r(?:e(?:f(?::[^\]]*)?)?)?$/,
      );
    expect(safeStreamingText(answer, fixture)).toBe("Use Kubernetes [Kubernetes].");
    expect(safeStreamingText("Text [ref:invented] [ref:bad marker]", fixture)).toBe("Text");
  });
  test("transport failure before token falls back once", async () => {
    let count = 0;
    await streamWithFallback(
      async () => {
        throw Error("offline");
      },
      async () => {
        count++;
        return { ok: false, error: "fallback" };
      },
      new AbortController().signal,
      () => {},
    );
    expect(count).toBe(1);
  });
  test("after token or Stop never replays", async () => {
    for (const stop of [false, true]) {
      const controller = new AbortController();
      let count = 0;
      await expect(
        streamWithFallback(
          async (emit) => {
            if (stop) controller.abort();
            else emit("hello");
            throw Error("gone");
          },
          async () => {
            count++;
            return { ok: false, error: "fallback" };
          },
          controller.signal,
          () => {},
        ),
      ).rejects.toThrow();
      expect(count).toBe(0);
    }
  });
  test("terminal error is not automatically replayed", async () => {
    let count = 0;
    const result = await streamWithFallback(
      async () => ({ ok: false, error: "budget denied" }),
      async () => {
        count++;
        return { ok: false, error: "fallback" };
      },
      new AbortController().signal,
      () => {},
    );
    expect(result).toEqual({ ok: false, error: "budget denied" });
    expect(count).toBe(0);
  });
  test("only progress phases precede the settled terminal result (no answer text)", async () => {
    const events = [
      { type: "text", text: "Hi" },
      { type: "status", phase: "generating" },
      { type: "done", result: { ok: false, error: "test" } },
    ];
    const seen: string[] = [];
    const response = new Response(
      events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""),
      { headers: { "Content-Type": "text/event-stream" } },
    );
    expect(
      await consumeAssistantStream(response, new AbortController().signal, (text) =>
        seen.push(text),
      ),
    ).toEqual({ ok: false, error: "test" });
    expect(seen).toEqual(["generating"]);
  });
});
test("four real-data starters and UTC reset", () => {
  const items = fixture.map((i) => ({
    ...i,
    history: [{ date: i.id === "r" ? "2026-11-14" : "2026-01-01" }],
  })) as RadarItem[];
  const starters = assistantStarters(items, [{ id: "platforms", name: "Platforms" }]);
  expect(starters).toHaveLength(4);
  expect(starters[2]).toContain("React.js");
  // Governance questions show what the assistant can answer from the technology records.
  expect(starters[0]).toBe("Which technologies are overdue for review on the radar?");
  expect(starters[2]).toBe("Who owns React.js and when was it last updated on the radar?");
  expect(nextDailyReset(new Date("2026-11-14T23:00:00Z"))).toBe(Date.parse("2026-11-15T00:00:00Z"));
});
