import { expect, test } from "bun:test";
import { consumeAssistantStream, streamWithFallback, type AssistantResult } from "./assistant-wire";

const OK: AssistantResult = {
  ok: true,
  reply: "Settled answer",
  refs: [],
  evidence: false,
  logId: null,
  latencyMs: 1,
  remainingToday: 3,
};
const sse = (events: object[]) =>
  new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  });

test("legacy text/delta events never reach the UI; only phases and the settled result do", async () => {
  const phases: string[] = [];
  const result = await consumeAssistantStream(
    sse([
      { type: "ready" },
      { type: "status", phase: "generating" },
      { type: "delta", text: "leak" },
      { type: "text", text: "leak" },
      { type: "status", phase: "bogus" },
      { type: "done", result: OK },
    ]),
    new AbortController().signal,
    (p) => phases.push(p),
  );
  expect(phases).toEqual(["generating"]);
  expect(result).toEqual(OK);
});

test("explicit Stop never retries over the fallback", async () => {
  const c = new AbortController();
  let fallbacks = 0;
  const run = streamWithFallback(
    async () => {
      c.abort();
      throw new Error("aborted");
    },
    async () => (fallbacks++, OK),
    c.signal,
    () => undefined,
  );
  await expect(run).rejects.toThrow("aborted");
  expect(fallbacks).toBe(0);
});

test("fallback receives the same abort signal and is used only before generation", async () => {
  const c = new AbortController();
  let seen: AbortSignal | undefined;
  const vias: string[] = [];
  const res = await streamWithFallback(
    async () => {
      throw new Error("stream_unavailable");
    },
    async (signal) => ((seen = signal), OK),
    c.signal,
    (_p, via) => vias.push(via),
  );
  expect(res).toEqual(OK);
  expect(seen).toBe(c.signal);
  expect(vias).toEqual(["fallback"]);

  let fallbacks = 0;
  await expect(
    streamWithFallback(
      async (onPhase) => {
        onPhase("generating");
        throw new Error("stream_incomplete");
      },
      async () => (fallbacks++, OK),
      new AbortController().signal,
      () => undefined,
    ),
  ).rejects.toThrow("stream_incomplete");
  expect(fallbacks).toBe(0);
});
