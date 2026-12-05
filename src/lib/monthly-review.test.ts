import { beforeEach, expect, mock, test } from "bun:test";

type Prompt = { system: string; user: string };
type Call = {
  requestKey: string;
  ar: boolean;
  plan: (max: number) => Prompt[];
  failOnTruncation?: boolean;
  prompts?: Prompt[];
};
let calls: Call[] = [];
/** Database output-token limit the fake gate hands to plan(). */
let gateLimit = 6000;
let reply: (
  n: number,
  prompts: Prompt[],
) => {
  ok: boolean;
  code?: string;
  texts?: string[];
  model?: string;
  host?: string;
};
mock.module("@/lib/ai-run.server", () => ({
  runProviderBatch: async (a: Call) => {
    calls.push(a);
    const prompts = a.plan(gateLimit);
    a.prompts = prompts;
    return reply(calls.length, prompts);
  },
}));
const { runMonthlyReview, reviewChunkSize, chunkItems, mergeReviews } =
  await import("./monthly-review.server");

let radarRows: { id: string; data: Record<string, unknown> }[] = [];
const rings = ["adopt", "trial", "assess", "hold"];
const makeItems = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `t${i}`,
    data: { name: `Tech ${i}`, ring: rings[i % 4], quadrant: "tools" },
  }));
/** Reviews every ref in the prompt; suggests "hold" for every 3rd item so some are moves. */
const reviewAll = (p: Prompt) => {
  const refs = [...p.system.matchAll(/"ref":"(t\d+)"/g)].map((m) => m[1]);
  return JSON.stringify({
    summary: `chunk ${refs[0]}`,
    reviews: refs.map((ref) => ({
      ref,
      suggested: Number(ref!.slice(1)) % 3 === 0 ? "hold" : rings[Number(ref!.slice(1)) % 4],
      reason: "r",
    })),
  });
};

function fakeDb(existing: { kind: string; lang: string }[] = []) {
  const inserts: Record<string, unknown>[] = [];
  const db = {
    inserts,
    from(table: string) {
      const f: Record<string, string> = {};
      const q = {
        select: () => q,
        eq: (k: string, v: string) => ((f[k] = v), q),
        limit: async () =>
          table === "radar_items_public"
            ? { data: radarRows }
            : { data: existing.filter((e) => e.kind === f.kind && e.lang === f.lang) },
        order: () => q,
        range: async (from: number, to: number) => ({
          data: table === "radar_items_public" ? radarRows.slice(from, to + 1) : [],
          error: null,
        }),
        insert: async (row: Record<string, unknown>) => (inserts.push(row), { error: null }),
      };
      return q;
    },
  };
  return db;
}
const opts = {
  userId: "u",
  force: false,
  keyPrefix: "cron",
  now: new Date("2026-11-01T02:42:00Z"),
};
beforeEach(() => {
  calls = [];
  gateLimit = 6000;
  radarRows = [];
  reply = (_n, prompts) => ({ ok: true, texts: prompts.map(() => "{}"), model: "m", host: "h" });
});

test("requests English drafts only: two provider calls, no Arabic", async () => {
  const r = await runMonthlyReview(fakeDb(), opts);
  expect(calls.length).toBe(2);
  expect(calls.every((c) => c.requestKey.includes("-en-"))).toBe(true);
  expect(r.results.every((x) => x.lang === "en")).toBe(true);
});
for (const code of ["provider_unavailable", "timeout"]) {
  test(`${code} failure on the first call makes no second provider call`, async () => {
    reply = () => ({ ok: false, code });
    const r = await runMonthlyReview(fakeDb(), opts);
    expect(calls.length).toBe(1);
    expect(r.results).toEqual([{ kind: "monthly_candidates", lang: "en", status: code }]);
  });
}
test("already_done skip still works without calling the provider", async () => {
  const db = fakeDb([
    { kind: "monthly_candidates", lang: "en" },
    { kind: "monthly_ring_review", lang: "en" },
  ]);
  const r = await runMonthlyReview(db, opts);
  expect(calls.length).toBe(0);
  expect(r.results.map((x) => x.status)).toEqual(["already_done", "already_done"]);
});

test("chunk size fits the output limit and never drops below one item", () => {
  expect(reviewChunkSize(6000)).toBe(40);
  expect(reviewChunkSize(1000)).toBe(4);
  expect(reviewChunkSize(100)).toBe(1);
  expect(chunkItems([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
});

test("300 items at a 1000-token limit: one reservation, many calls, complete merged draft", async () => {
  gateLimit = 1000;
  radarRows = makeItems(310); // ceiling keeps the first 300
  reply = (_n, prompts) => ({
    ok: true,
    texts: prompts.map((p) =>
      p.system.includes('"ref"') ? reviewAll(p) : '{"summary":"s","candidates":[]}',
    ),
    model: "m",
    host: "h",
  });
  const db = fakeDb();
  const r = await runMonthlyReview(db, opts);
  expect(r.results.map((x) => x.status)).toEqual(["ok", "ok"]);
  // One budget reservation per kind, regardless of chunk count.
  expect(calls.length).toBe(2);
  expect(calls.every((c) => c.failOnTruncation === true)).toBe(true);
  const review = calls[1]!;
  expect(review.prompts!.length).toBe(75); // 300 items / 4 per call
  const row = db.inserts.find((x) => x["kind"] === "monthly_ring_review")!;
  const content = row["content"] as { reviews: { ref: string; action: string }[]; summary: string };
  expect(content.reviews.length).toBe(300);
  expect(new Set(content.reviews.map((x) => x.ref)).size).toBe(300);
  expect(content.reviews.some((x) => x.ref === "t300")).toBe(false);
  // Moves first, original item order kept inside each group.
  const firstKeep = content.reviews.findIndex((x) => x.action === "keep");
  expect(content.reviews.slice(firstKeep).every((x) => x.action === "keep")).toBe(true);
  const moves = content.reviews.slice(0, firstKeep).map((x) => Number(x.ref.slice(1)));
  expect(moves).toEqual([...moves].sort((a, b) => a - b));
  expect(row["prompt_version"]).toBe("monthly-v3");
  expect(Object.keys(row).sort()).toEqual(
    [
      "content",
      "created_by",
      "kind",
      "lang",
      "model",
      "period",
      "prompt_version",
      "provider_host",
      "scheduled",
    ].sort(),
  );
});

test("candidates stay one call with the whole radar as context", async () => {
  gateLimit = 1000;
  radarRows = makeItems(40);
  await runMonthlyReview(fakeDb(), opts);
  expect(calls[0]!.prompts!.length).toBe(1);
  expect(calls[0]!.prompts![0]!.system).toContain("Tech 39");
});

test("one unreadable chunk saves nothing for that kind", async () => {
  gateLimit = 1000;
  radarRows = makeItems(20);
  reply = (_n, prompts) => ({
    ok: true,
    texts: prompts.map((p, i) =>
      i === 2
        ? "not json"
        : p.system.includes('"ref"')
          ? reviewAll(p)
          : '{"summary":"s","candidates":[]}',
    ),
    model: "m",
    host: "h",
  });
  const db = fakeDb();
  const r = await runMonthlyReview(db, opts);
  expect(r.results[1]).toEqual({ kind: "monthly_ring_review", lang: "en", status: "unparseable" });
  expect(db.inserts.some((x) => x["kind"] === "monthly_ring_review")).toBe(false);
});

test("a truncated batch stops the run like other provider failures", async () => {
  radarRows = makeItems(10);
  reply = () => ({ ok: false, code: "truncated" });
  const db = fakeDb();
  const r = await runMonthlyReview(db, opts);
  expect(calls.length).toBe(1);
  expect(r.results).toEqual([{ kind: "monthly_candidates", lang: "en", status: "truncated" }]);
  expect(db.inserts.length).toBe(0);
});

test("mergeReviews keeps one review per ref and joins summaries", () => {
  const rv = (ref: string, action: "keep" | "move") =>
    ({
      ref,
      name: ref,
      current: "adopt",
      suggested: "adopt",
      action,
      reason: "",
      source: "",
    }) as never;
  const m = mergeReviews([
    { summary: "a", reviews: [rv("x", "keep"), rv("y", "move")] },
    { summary: "", reviews: [rv("x", "move"), rv("z", "keep")] },
  ]);
  expect(m.reviews.map((r: { ref: string }) => r.ref)).toEqual(["y", "x", "z"]);
  expect(m.summary).toBe("a");
});

test("a refusal surfaces its English message and stops the run", async () => {
  radarRows = makeItems(4);
  const msg = "The AI service is temporarily unavailable.";
  reply = () => ({ ok: false, code: "provider_unavailable", error: msg });
  const db = fakeDb();
  const res = await runMonthlyReview(db as never, opts);
  expect(res.results).toEqual([
    {
      kind: expect.any(String),
      lang: expect.any(String),
      status: "provider_unavailable",
      message: msg,
    },
  ]);
  expect(db.inserts.length).toBe(0);
});
