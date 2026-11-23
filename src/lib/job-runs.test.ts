import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { JOBS, jobIdFromPath, summarizeJobBody } from "./job-runs";

describe("job runs", () => {
  test("catalog lists every job route", () => {
    const routes = readdirSync("src/routes/api/public/jobs")
      .map((f) => f.replace(/\.ts$/, ""))
      .sort();
    expect(JOBS.map((j) => j.id).sort()).toEqual(routes);
  });
  test("cron schedules match the Vercel config", () => {
    const vite = readFileSync("vite.config.ts", "utf8");
    for (const j of JOBS.filter((x) => x.cron)) {
      expect(vite).toContain(`path: "/api/public/jobs/${j.id}", schedule: "${j.cron}"`);
    }
  });
  test("paths and summaries", () => {
    expect(jobIdFromPath("/api/public/jobs/ai-trends")).toBe("ai-trends");
    expect(jobIdFromPath("/api/public/jobs/unknown")).toBeNull();
    expect(jobIdFromPath("/api/public/jobs/ai-trends/x")).toBeNull();
    expect(summarizeJobBody(200, '{"skipped":"feature_disabled"}')).toBe(
      "Skipped: feature disabled",
    );
    expect(summarizeJobBody(500, '{"error":"provider_timeout"}')).toBe("Error: provider_timeout");
    expect(summarizeJobBody(200, '{"recipients":3,"month":"2027-03","items":[1]}')).toBe(
      "recipients: 3, month: 2027-03",
    );
    expect(summarizeJobBody(502, "<html>")).toBe("HTTP 502");
  });
});
