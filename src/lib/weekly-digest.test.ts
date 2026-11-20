import { describe, expect, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { compileWeeklyDigest, sendWeeklyDigest } from "./weekly-digest.server";

function client() {
  const sent: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const reads: string[] = [];
  const tables: Record<string, unknown[]> = {
    radar_items: [],
    radar_change_events: [],
    technology_requests: [],
    request_assignments: [],
    request_decisions: [],
    notification_preferences: [{ user_id: "opted-in-user" }],
  };
  const db = {
    from: (table: string) => {
      reads.push(table);
      const result = { data: tables[table] ?? [], error: null };
      const query = {
        select: () => query,
        gte: () => query,
        eq: () => query,
        then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve),
      };
      return query;
    },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      sent.push({ fn, args });
      return { data: null, error: null };
    },
  } as unknown as SupabaseClient;
  return { db, sent, reads };
}

describe("R01 weekly digest service-client continuity", () => {
  test("preview compiles without sending any notification", async () => {
    const { db, sent } = client();
    const summary = await compileWeeklyDigest(db, new Date("2026-10-31T11:00:00Z"));
    expect(summary.since).toBe("2026-10-24T11:00:00.000Z");
    expect(summary.moves).toEqual([]);
    expect(sent).toEqual([]);
  });
  test("test delivery uses only the current admin through the supplied service client", async () => {
    const { db, sent, reads } = client();
    expect(await sendWeeklyDigest(db, "current-admin")).toEqual({ recipients: 1 });
    expect(reads).not.toContain("notification_preferences");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      fn: "notify_users",
      args: { _user_ids: ["current-admin"], _kind: "request_stage" },
    });
  });
  test("scheduled delivery reads opted-in recipients through the supplied service client", async () => {
    const { db, sent } = client();
    expect(await sendWeeklyDigest(db)).toMatchObject({ recipients: 1 });
    expect(sent[0]).toMatchObject({ fn: "notify_users", args: { _user_ids: ["opted-in-user"] } });
  });
});
