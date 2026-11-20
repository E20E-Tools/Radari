import { afterEach, describe, expect, test } from "bun:test";
import { authenticateCronRequest } from "./cron-auth";

const req = (token?: string) =>
  new Request("https://x.test/api/public/jobs/health-checks", {
    method: "POST",
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
const KEYS = [
  "CRON_SECRET",
  "CRON_SECRET_PREVIOUS",
  "LOVABLE_CRON_SECRET",
  "LOVABLE_CRON_SECRET_PREVIOUS",
];
afterEach(() => {
  for (const k of KEYS) delete process.env[k];
});

describe("scheduled job authentication", () => {
  test("CRON_SECRET is accepted, wrong or missing tokens are not", async () => {
    process.env["CRON_SECRET"] = "s3cret";
    expect(await authenticateCronRequest(req("s3cret"))).toBeNull();
    expect((await authenticateCronRequest(req("nope")))?.status).toBe(401);
    expect((await authenticateCronRequest(req()))?.status).toBe(401);
  });

  test("the previous secret still works during rotation", async () => {
    process.env["CRON_SECRET"] = "new";
    process.env["CRON_SECRET_PREVIOUS"] = "old";
    expect(await authenticateCronRequest(req("old"))).toBeNull();
  });

  test("the legacy LOVABLE_ names keep working", async () => {
    process.env["LOVABLE_CRON_SECRET"] = "legacy";
    expect(await authenticateCronRequest(req("legacy"))).toBeNull();
  });

  test("no configured secret is a server configuration error", async () => {
    expect((await authenticateCronRequest(req("anything")))?.status).toBe(500);
  });
});
