import { beforeEach, expect, mock, test } from "bun:test";

let mode: "count" | "down" = "count";
const hits = new Map<string, number>();
mock.module("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    rpc: async (_fn: string, a: { _client: string; _endpoint: string; _tier: string }) => {
      if (mode === "down") return { data: null, error: { message: "db down" } };
      const k = `${a._client}|${a._endpoint}`;
      const n = (hits.get(k) ?? 0) + 1;
      hits.set(k, n);
      return {
        data: { allowed: n <= 100, limit: 100, remaining: Math.max(0, 100 - n), reset: 0 },
        error: null,
      };
    },
  },
}));
const { requireAuthRate } = await import("./auth-rate.server");
const { checkRateLimit } = await import("./rate-limit");

beforeEach(() => {
  mode = "count";
  hits.clear();
});

test("an account over 100 report exports a minute is refused; another account is not", async () => {
  for (let i = 0; i < 100; i++) await requireAuthRate("user-a", "reports:downloadFullCsv");
  await expect(requireAuthRate("user-a", "reports:downloadFullCsv")).rejects.toThrow(
    "Too many requests",
  );
  await expect(requireAuthRate("user-b", "reports:downloadFullCsv")).resolves.toBeUndefined();
});

test("anonymous writes fail closed when the limiter is down; reads stay open", async () => {
  mode = "down";
  const req = new Request("https://x.test/api/public/track");
  const write = await checkRateLimit(req, "track", "anonymous", true);
  expect(write.allowed).toBe(false);
  expect(write.unavailable).toBe(true);
  const read = await checkRateLimit(req, "radar", "anonymous");
  expect(read.allowed).toBe(true);
});

test("expensive signed-in actions call the per-account limit", async () => {
  for (const [file, names] of Object.entries({
    reports: ["downloadFullCsv"],
    assistant: ["rateAnswer"],
    "api-keys": ["createApiKey", "revokeApiKey"],
    staff: ["createStaffUser", "updateStaffAccount", "setStaffRole"],
    members: ["updateMember", "deleteMember"],
    "ai-provider": ["saveAiProvider"],
    // Committee server functions are split across committee-*.functions.ts; keys stay "committee:<name>".
    "committee-decisions": ["decideCommitteeItem"],
    "committee-actions": ["sendCommitteeMom"],
    "committee-meetings": ["createCommitteeMeeting"],
  })) {
    const src = await Bun.file(`src/lib/${file}.functions.ts`).text();
    const key = file.startsWith("committee-") ? "committee" : file;
    for (const n of names) expect(src).toContain(`requireAuthRate(context.userId, "${key}:${n}")`);
  }
  for (const f of ["track", "client-error", "csp-report"])
    expect(await Bun.file(`src/routes/api/public/${f}.ts`).text()).toContain('"anonymous", true)');
});
