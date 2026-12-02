import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { isDisposableDatabase } from "./disposable-db";

const temp = tmpdir();
const ok = (marker: string, host = marker) =>
  isDisposableDatabase({ RADAR_DISPOSABLE_DB: marker, PGHOST: host }, temp);

describe("disposable database marker", () => {
  test("accepts the runners' socket folders", () => {
    expect(ok("/tmp/radar-db-current-abc")).toBe(true);
    expect(ok(join(temp, "radar-db-current-abc"))).toBe(true);
  });

  test("rejects a host name or a PGHOST that differs from the marker", () => {
    expect(ok("/tmp/radar-db-x", "db.example.supabase.co")).toBe(false);
    expect(ok(join(temp, "radar-db-x"), "localhost")).toBe(false);
    expect(isDisposableDatabase({ PGHOST: "/tmp/radar-db-x" }, temp)).toBe(false);
  });

  test("rejects other folders, nested folders and relative paths", () => {
    expect(ok(join(temp, "other-db"))).toBe(false);
    expect(ok(join(temp, "nested", "radar-db-x"))).toBe(false);
    expect(ok(join("/home/user", "radar-db-x"))).toBe(false);
    expect(ok("radar-db-x")).toBe(false);
  });

  test("rejects paths that climb out of the temp folder", () => {
    expect(ok("/tmp/radar-db-x/../../var/run/postgresql")).toBe(false);
    expect(ok("/tmp/radar-db-x/..")).toBe(false);
    expect(ok("/tmp/radar-db-x/nested")).toBe(false);
    expect(ok(join(temp, "radar-db-x", "..", "..", "other"))).toBe(false);
  });
});
