import { expect, test } from "bun:test";
import { requireIsolatedIngestion } from "./isolated-ingestion";

const isolated = {
  TRACK_ISOLATED_TESTS: "1",
  RADAR_DISPOSABLE_DB: "/tmp/radar-db-example",
  PGHOST: "/tmp/radar-db-example",
  RADAR_ISOLATED_APP_DB: "/tmp/radar-db-example",
  TRACK_BASE_URL: "http://127.0.0.1:18080",
};
test("ingestion refuses absent opt-in before any request", () => {
  expect(() => requireIsolatedIngestion({ ...isolated, TRACK_ISOLATED_TESTS: "" })).toThrow(
    "ingestion_opt_in_required",
  );
});
test("localhost preview alone is not isolated ingestion", () => {
  expect(() =>
    requireIsolatedIngestion({ ...isolated, TRACK_BASE_URL: "http://localhost:8080" }),
  ).toThrow("isolated_app_url_required");
});
test("ingestion refuses a missing or mismatched app/database marker", () => {
  expect(() => requireIsolatedIngestion({ ...isolated, RADAR_ISOLATED_APP_DB: "" })).toThrow(
    "isolated_app_database_required",
  );
  expect(() => requireIsolatedIngestion({ ...isolated, PGHOST: "production" })).toThrow(
    "isolated_app_database_required",
  );
});
test("ingestion refuses hosted origins and hosted sessions", () => {
  expect(() =>
    requireIsolatedIngestion({
      ...isolated,
      TRACK_BASE_URL: "https://radar.e20e.tools",
    }),
  ).toThrow("isolated_app_url_required");
  expect(() =>
    requireIsolatedIngestion({ ...isolated, LOVABLE_BROWSER_AUTH_STATUS: "injected" }),
  ).toThrow("hosted_session_forbidden");
});
test("isolated launch contract accepts a separate loopback app", () => {
  expect(requireIsolatedIngestion(isolated)).toBe("http://127.0.0.1:18080");
});
