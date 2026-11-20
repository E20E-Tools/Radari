import { describe, expect, test } from "bun:test";
import { acceptSuggestionItem, isMissingFunction } from "./ai-suggest-accept";

type Call = { fn: string; args: Record<string, unknown> };
function fake(responses: Record<string, { data?: unknown; error?: unknown }>, row?: unknown) {
  const calls: Call[] = [];
  const client = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      const r = responses[fn] ?? {};
      return { data: r.data ?? null, error: r.error ?? null };
    },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row ?? null }) }) }),
    }),
  };
  return { client: client as never, calls };
}
const move = {
  suggestionId: "s",
  key: "k",
  kind: "move" as const,
  itemId: "kafka",
  payload: { ring: "hold", reason: "r", description: "r", opportunities: "r" },
};

describe("AI suggestion acceptance", () => {
  test("uses the atomic function and returns its request id", async () => {
    const { client, calls } = fake({ ai_suggestion_accept_item: { data: "req-1" } });
    expect(await acceptSuggestionItem(client, move)).toEqual({ ok: true, requestId: "req-1" });
    expect(calls.map((c) => c.fn)).toEqual(["ai_suggestion_accept_item"]);
  });
  test("atomic refusal (e.g. already dismissed) is reported, nothing else runs", async () => {
    const { client, calls } = fake({
      ai_suggestion_accept_item: { error: { code: "P0001", message: "already_dismissed" } },
    });
    expect(await acceptSuggestionItem(client, move)).toEqual({
      ok: false,
      error: "already_dismissed",
    });
    expect(calls).toHaveLength(1);
  });
  test("fallback derives the real quadrant instead of a placeholder", async () => {
    const { client, calls } = fake(
      {
        ai_suggestion_accept_item: { error: { code: "PGRST202", message: "x" } },
        submit_technology_request: { data: "req-2" },
      },
      { data: { name: "Kafka", quadrant: "platforms" } },
    );
    expect(await acceptSuggestionItem(client, move)).toEqual({ ok: true, requestId: "req-2" });
    const payload = calls.find((c) => c.fn === "submit_technology_request")!.args
      ._payload as Record<string, string>;
    expect(payload.quadrant).toBe("platforms");
    expect(payload.name).toBe("Kafka");
  });
  test("fallback refuses a deleted technology", async () => {
    const { client } = fake({
      ai_suggestion_accept_item: { error: { code: "PGRST202", message: "x" } },
    });
    expect(await acceptSuggestionItem(client, move)).toEqual({
      ok: false,
      error: "Technology not found",
    });
  });
  test("fallback reports a failed acceptance instead of full success", async () => {
    const { client } = fake(
      {
        ai_suggestion_accept_item: { error: { code: "PGRST202", message: "x" } },
        submit_technology_request: { data: "req-3" },
        ai_suggestion_review_item: { error: { message: "not_draft" } },
      },
      { data: { name: "Kafka", quadrant: "platforms" } },
    );
    const r = await acceptSuggestionItem(client, move);
    expect(r.ok).toBe(false);
  });
  test("missing-function detection", () => {
    expect(isMissingFunction({ code: "PGRST202" })).toBe(true);
    expect(isMissingFunction({ code: "P0001", message: "already_dismissed" })).toBe(false);
    expect(isMissingFunction(null)).toBe(false);
  });
});
