import { describe, expect, test } from "bun:test";
import { makeProvenance, provenanceMismatch } from "./provenance";

const env = { GITHUB_SHA: "abc", GITHUB_RUN_ID: "7", GITHUB_RUN_ATTEMPT: "1" };
describe("dependency report provenance", () => {
  test("a report from this run and lockfile is accepted", () => {
    expect(provenanceMismatch(makeProvenance(env, "lock"), env, "lock")).toBeNull();
  });
  test("an old report is never relabelled as a new run", () => {
    const old = makeProvenance({ ...env, GITHUB_RUN_ID: "6" }, "lock");
    expect(provenanceMismatch(old, env, "lock")).toContain("run_id");
  });
  test("a retry attempt does not reuse the previous attempt's report", () => {
    const first = makeProvenance(env, "lock");
    expect(provenanceMismatch(first, { ...env, GITHUB_RUN_ATTEMPT: "2" }, "lock")).toContain(
      "run_attempt",
    );
  });
  test("a report for a different lockfile is rejected", () => {
    expect(provenanceMismatch(makeProvenance(env, "lock"), env, "lock2")).toContain("lock_sha256");
  });
  test("missing provenance (install failed before scanning) is rejected", () => {
    expect(provenanceMismatch(undefined, env, "lock")).toBe("missing provenance");
  });
});
