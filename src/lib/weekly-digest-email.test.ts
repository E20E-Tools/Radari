import { afterEach, describe, expect, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { digestEmailText, emailWeeklyDigest } from "./weekly-digest.server";

const summary = {
  since: "2026-10-25T00:00:00.000Z",
  until: "2026-11-01T00:00:00.000Z",
  moves: [{ name: "Kafka", nameAr: undefined, from: "trial", to: "adopt", date: "2026-10-30" }],
  added: [{ id: "x", name: "Bun" }],
  requests: [],
  reviewers: [{ id: "r", pending: 2, overdue: 1 }],
};
const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe("weekly digest email", () => {
  test("skips silently without both secrets and never reads preferences", async () => {
    delete process.env["RESEND_API_KEY"];
    process.env["COMMITTEE_FROM_EMAIL"] = "radar@example.com";
    let touched = false;
    const client = {
      from: () => {
        touched = true;
        throw new Error("must not query");
      },
    } as unknown as SupabaseClient;
    expect(await emailWeeklyDigest(client, ["u1"], summary as never)).toEqual({
      skipped: "not_configured",
    });
    expect(touched).toBe(false);
  });

  test("email text carries the same summary counts", () => {
    const t = digestEmailText(summary as never);
    expect(t).toContain("Ring moves (1)");
    expect(t).toContain("Kafka: trial -> adopt");
    expect(t).toContain("Technologies added (1)");
    expect(t).toContain("Reviews: 2 pending, 1 overdue");
  });

  test("a user already emailed this week is rate limited, not re-sent", async () => {
    process.env["RESEND_API_KEY"] = "k";
    process.env["COMMITTEE_FROM_EMAIL"] = "radar@example.com";
    let sends = 0;
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      sends++;
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const chain = (result: unknown) => {
      const c: Record<string, unknown> = {};
      for (const k of ["select", "in", "eq", "update"]) c[k] = () => c;
      c["then"] = (r: (v: unknown) => void) => r(result);
      return c;
    };
    const client = {
      from: (t: string) =>
        t === "notification_preferences"
          ? chain({ data: [{ user_id: "u1" }], error: null })
          : {
              insert: () => chain({ data: [], error: { code: "23505" } }),
              update: () => chain({}),
            },
      auth: { admin: { getUserById: async () => ({ data: { user: { email: "a@b.c" } } }) } },
    } as unknown as SupabaseClient;
    try {
      expect(await emailWeeklyDigest(client, ["u1"], summary as never)).toEqual({
        rate_limited: 1,
      });
      expect(sends).toBe(0);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
