import { describe, expect, test } from "bun:test";
import { toImportOutcome } from "./import-report";

describe("import outcome", () => {
  test("success reports exact counts", () => {
    expect(toImportOutcome({ adds: 2, updates: 3, skipped: 1, total: 6 }, null)).toEqual({
      ok: true,
      adds: 2,
      updates: 3,
      skipped: 1,
      total: 6,
    });
  });
  test("partial failure is never reported as success and lists each failed row", () => {
    const r = toImportOutcome(null, {
      message: "import_failed",
      details: JSON.stringify({
        total: 5,
        failed: [{ row: 4, id: "x", name: "X", error: "invalid_ring" }],
      }),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.failed).toHaveLength(1);
      expect(r.failed[0]?.row).toBe(4);
      expect(r.total).toBe(5);
    }
  });
  test("missing reply is a failure", () => {
    expect(toImportOutcome(null, null).ok).toBe(false);
  });
});
