import { describe, expect, test } from "bun:test";
import {
  canPublish,
  shortReason,
  explainAiError,
  opsSignals,
  securitySignals,
  type OpsHealth,
  type SecurityOverview,
} from "./ops-governance";

const now = new Date("2026-10-15T12:00:00Z").getTime();
const daysAgo = (d: number) => new Date(now - d * 86_400_000).toISOString();
const ops = (o: Partial<OpsHealth> = {}): OpsHealth => ({
  ai_ok_24h: 10,
  ai_failed_24h: 0,
  ai_last_error: null,
  outbox_pending: 0,
  outbox_failing: 0,
  last_monthly_review: daysAgo(3),
  last_snapshot: daysAgo(1),
  last_edition: null,
  oldest_raw_event: daysAgo(5),
  raw_events: 10,
  last_item_change: null,
  items: 5,
  public_items: 5,
  reviews_overdue: 0,
  db_size_mb: 20,
  ...o,
});
const sec = (o: Partial<SecurityOverview> = {}): SecurityOverview => ({
  admins: 2,
  admins_active: 2,
  admins_without_mfa: 0,
  editors: 0,
  viewers: 0,
  suspended: 0,
  tables_without_rls: [],
  anon_writable_tables: [],
  anon_executable_definer_functions: 0,
  approved_only: false,
  public_adr_leaks: 0,
  unreviewed_sensitive_changes: 0,
  untrusted_admin_events_7d: 0,
  ...o,
});

describe("pre-publish validation", () => {
  test("errors block publishing, warnings do not", () => {
    expect(
      canPublish([{ level: "warning", code: "missing_description", item_id: "a", message: "" }]),
    ).toBe(true);
    expect(
      canPublish([{ level: "error", code: "duplicate_name", item_id: "a", message: "" }]),
    ).toBe(false);
  });
});

describe("operational health", () => {
  test("AI failure rate over 50% is bad, over 10% is a warning", () => {
    expect(opsSignals(ops({ ai_ok_24h: 4, ai_failed_24h: 6 }), now).ai).toBe("bad");
    expect(opsSignals(ops({ ai_ok_24h: 8, ai_failed_24h: 2 }), now).ai).toBe("warn");
    expect(opsSignals(ops(), now).ai).toBe("ok");
  });
  test("monthly review older than 35 days is a warning", () => {
    expect(opsSignals(ops({ last_monthly_review: daysAgo(36) }), now).monthly).toBe("warn");
  });
  test("no backup in 7 days is a warning", () => {
    expect(opsSignals(ops({ last_snapshot: daysAgo(8) }), now).backup).toBe("warn");
    expect(opsSignals(ops({ last_snapshot: null }), now).backup).toBe("warn");
  });
  test("raw visitor events older than the 30-day limit mean pruning stopped", () => {
    expect(opsSignals(ops({ oldest_raw_event: daysAgo(40) }), now).pruning).toBe("bad");
  });
});

describe("security signals", () => {
  test("visitor write access or missing RLS is bad", () => {
    expect(securitySignals(sec({ anon_writable_tables: ["x"] })).anonWrites).toBe("bad");
    expect(securitySignals(sec({ tables_without_rls: ["x"] })).rls).toBe("bad");
  });
  test("a single active admin is a warning", () => {
    expect(securitySignals(sec({ admins_active: 1 })).admins).toBe("warn");
  });
});

describe("AI error explanations", () => {
  test("empty answers cut by length are named as such", () => {
    expect(explainAiError("empty finish=length")[0]).toBe(
      "Answer ran out of length before any text",
    );
    expect(explainAiError("endpoint_refused:dns_failed timeout")[0]).toBe(
      "Provider address lookup failed on the server",
    );
    expect(explainAiError("http_404: model gone")[0]).toBe(
      "Model or address not found at the provider",
    );
  });
});

describe("shortReason", () => {
  test("keeps short reasons and collapses spacing", () => {
    expect(shortReason("  Cheaper\n and safer ")).toBe("Cheaper and safer");
  });
  test("cuts long reasons to 140 characters", () => {
    const r = shortReason("a".repeat(300));
    expect(r.length).toBe(140);
    expect(r.endsWith("…")).toBe(true);
  });
  test("empty reason gives empty text", () => {
    expect(shortReason(null)).toBe("");
  });
});
