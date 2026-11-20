import { expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

test("permission runner requires the isolation marker", () => {
  expect(isDisposableDatabase({ PGHOST: "/tmp/radar-db-test" })).toBe(false);
});
test("permission runner refuses a host different from the isolated marker", () => {
  expect(
    isDisposableDatabase({ RADAR_DISPOSABLE_DB: "/tmp/radar-db-test", PGHOST: "127.0.0.1" }),
  ).toBe(false);
});
test("permission runner refuses a marker outside the disposable directory", () => {
  expect(
    isDisposableDatabase({ RADAR_DISPOSABLE_DB: "/tmp/other-db", PGHOST: "/tmp/other-db" }),
  ).toBe(false);
});
test("permission runner accepts the matching disposable socket directory", () => {
  expect(
    isDisposableDatabase({
      RADAR_DISPOSABLE_DB: "/tmp/radar-db-test",
      PGHOST: "/tmp/radar-db-test",
    }),
  ).toBe(true);
});
