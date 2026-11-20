import { describe, expect, test } from "bun:test";
import { dependencyCheck, ssoStatus } from "./security-checklist";
import type { DependencyAdvisory, DependencyReport } from "./dependency-monitoring.functions";

const now = new Date("2026-11-06T12:00:00Z");
const report = (over: Partial<DependencyReport> = {}): DependencyReport => ({
  repository: "r",
  workflow: "w",
  run_id: 1,
  run_attempt: 1,
  head_sha: "s",
  event: "schedule",
  scan_status: "complete",
  incomplete_reasons: [],
  received_at: "2026-11-02T05:20:00Z",
  ...over,
});
const adv = (
  severity: DependencyAdvisory["severity"],
  seen = "2026-11-02T05:20:00Z",
): DependencyAdvisory => ({
  package: "p",
  version: "1",
  advisory_id: "GHSA-x",
  severity,
  exposure: "production",
  patched_version: null,
  first_seen_at: seen,
  last_seen_at: seen,
  notified_at: null,
});
const q = (latest: DependencyReport | null, advisories: DependencyAdvisory[] = []) => ({
  isPending: false,
  isError: false,
  data: { allowed: true as const, latest, advisories, notices_enabled: false },
});

describe("dependency checklist state", () => {
  test("fresh complete report without findings is OK", () => {
    expect(dependencyCheck(q(report()), now).state).toBe("ok");
  });
  test("complete report with a critical finding is never OK", () => {
    const r = dependencyCheck(q(report(), [adv("critical")]), now);
    expect(r.state).toBe("attention");
    expect(r.detail).toContain("1 critical");
  });
  test("incomplete scan is attention, not clean", () => {
    expect(dependencyCheck(q(report({ scan_status: "incomplete" })), now).label).toBe("incomplete");
  });
  test("expired report is stale", () => {
    expect(dependencyCheck(q(report({ received_at: "2026-10-01T00:00:00Z" })), now).label).toBe(
      "stale",
    );
  });
  test("an old finding no longer seen in the latest report does not count", () => {
    expect(dependencyCheck(q(report(), [adv("high", "2026-10-01T00:00:00Z")]), now).state).toBe(
      "ok",
    );
  });
  test("failed status RPC is unknown, never healthy", () => {
    expect(dependencyCheck({ isPending: false, isError: true }, now).state).toBe("unknown");
  });
  test("no report received is attention", () => {
    expect(dependencyCheck(q(null), now).label).toBe("no report");
  });
});

describe("SSO status", () => {
  test("a saved domain is not reported as verified", () => {
    const s = ssoStatus({ ssoEnabled: true, ssoDomain: "corp.example", ssoEnforced: false });
    expect(s).toContain("verification not evidenced");
    expect(s).toContain("not enforced");
  });
  test("unconfigured SSO", () => {
    expect(ssoStatus({})).toBe("SSO not configured");
  });
});
