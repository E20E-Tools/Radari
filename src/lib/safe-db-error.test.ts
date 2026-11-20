import { describe, it, expect } from "bun:test";
import { safeDbMessage, GENERIC_DB_ERROR } from "./safe-db-error";

describe("safeDbMessage", () => {
  it("hides table/constraint details", () => {
    expect(safeDbMessage('duplicate key value violates unique constraint "assessments_pkey"')).toBe(
      GENERIC_DB_ERROR,
    );
    expect(safeDbMessage('relation "public.x" does not exist')).toBe(GENERIC_DB_ERROR);
  });
  it("maps permission errors to not_authorized", () => {
    expect(safeDbMessage("permission denied for table teams")).toBe("not_authorized");
  });
  it("keeps our own codes and sentences", () => {
    expect(safeDbMessage("revision_conflict")).toBe("revision_conflict");
    expect(safeDbMessage("Reason is required")).toBe("Reason is required");
  });
  it("hides empty messages", () => {
    expect(safeDbMessage(undefined)).toBe(GENERIC_DB_ERROR);
  });
});
