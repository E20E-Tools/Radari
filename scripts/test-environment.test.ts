import { expect, test } from "bun:test";
import { localTestEnvironment } from "./test-environment";

test("disposable tests keep browser/tool paths but discard hosted credentials and preloads", () => {
  expect(
    localTestEnvironment({
      PATH: "/bin",
      HOME: "/tmp",
      PLAYWRIGHT_BROWSERS_PATH: "/tmp/browsers",
      SUPABASE_SERVICE_ROLE_KEY: "fake",
      PGHOST: "hosted",
      LOVABLE_BROWSER_AUTH_STATUS: "injected",
      NODE_OPTIONS: "--require fake",
      UNKNOWN_TOKEN: "fake",
    }),
  ).toEqual({ PATH: "/bin", HOME: "/tmp", PLAYWRIGHT_BROWSERS_PATH: "/tmp/browsers" });
});

test("Archy-only browser selection survives isolation without hosted credentials", () => {
  expect(
    localTestEnvironment({ FEATURE_ARCHY_ONLY: "1", SUPABASE_SERVICE_ROLE_KEY: "fake" }),
  ).toEqual({ FEATURE_ARCHY_ONLY: "1" });
});
