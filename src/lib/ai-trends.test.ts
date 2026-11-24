import { describe, expect, test } from "bun:test";
import { normalizeItem } from "./assistant-context";
import {
  weekStart,
  parseTrendReport,
  trendsPrompt,
  parseTrendsState,
  trendChanges,
} from "./ai-trends";
import { refreshTrends, type RefreshDependencies } from "./ai-trends-refresh";

const target = normalizeItem("docker", { name: "Docker", ring: "adopt", quadrant: "tools" });
if (!target) throw new Error("Invalid fixture");
const items = [target];
const report = {
  summary: "Container platforms remain useful.",
  technologies: [
    {
      ref: "docker",
      benefit: "Reproducible environments",
      currentState: "Mature",
      future: "Evolving tooling",
      radarSuitability: "Retain with periodic review",
      suggestedRing: "adopt",
      ringReason: "Proven",
      applications: ["Build reproducible services"],
    },
  ],
};
const options = {
  requestId: "trends-test-request",
  scheduled: false,
  now: new Date("2026-11-05T18:42:00Z"),
};
function harness() {
  const calls: string[] = [];
  let published: unknown = "last good";
  const deps: RefreshDependencies = {
    claim: async () => {
      calls.push("claim");
      return { ok: true, token: "lease" };
    },
    loadItems: async () => {
      calls.push("read");
      return items;
    },
    generate: async () => {
      calls.push("generate");
      return {
        ok: true,
        text: JSON.stringify(report),
        model: "configured-model",
        host: "api.groq.com",
      };
    },
    finish: async (_token, result) => {
      calls.push("finish");
      if (result.report) published = result.report;
      return true;
    },
  };
  return { deps, calls, published: () => published };
}
test("weekly period starts Monday UTC across year boundary", () => {
  expect(weekStart(new Date("2027-01-03T23:59:59Z"))).toBe("2026-12-28");
  expect(weekStart(new Date("2027-01-04T00:00:00Z"))).toBe("2027-01-04");
});
test("database last-update timestamps accept explicit UTC offsets", () => {
  expect(
    parseTrendsState({
      report: null,
      updatedAt: "2026-11-05T18:42:00+00:00",
      period: null,
      paused: null,
      running: false,
      weeklyEnabled: false,
    })?.updatedAt,
  ).toBe("2026-11-05T18:42:00+00:00");
});
test("valid refresh saves only after a complete result", async () => {
  const h = harness();
  expect(await refreshTrends(h.deps, options)).toEqual({ ok: true });
  expect(h.calls).toEqual(["claim", "read", "generate", "finish"]);
  expect(h.published()).toEqual(report);
});
test("weekly disabled never loads data or calls AI", async () => {
  const h = harness();
  h.deps.claim = async () => ({ ok: false, code: "weekly_disabled" });
  expect(await refreshTrends(h.deps, { ...options, scheduled: true })).toEqual({
    ok: true,
    skipped: "weekly_disabled",
  });
  expect(h.calls).toEqual([]);
});
test("busy lease does not generate twice", async () => {
  const h = harness();
  h.deps.claim = async () => ({ ok: false, code: "busy" });
  expect((await refreshTrends(h.deps, options)).ok).toBe(false);
  expect(h.calls).toEqual([]);
});
test("unpriced or unsettled provider response retains last good data without retry", async () => {
  for (const code of ["user_daily_quota", "usage_unrecorded", "network", "truncated"]) {
    const h = harness();
    let count = 0;
    h.deps.generate = async () => {
      count++;
      return { ok: false, code, error: code };
    };
    expect((await refreshTrends(h.deps, options)).ok).toBe(false);
    expect(count).toBe(1);
    expect(h.published()).toBe("last good");
  }
});
test("incomplete or invented technology refs are rejected", () => {
  expect(parseTrendReport(JSON.stringify({ ...report, technologies: [] }), items)).toBeNull();
  expect(
    parseTrendReport(
      JSON.stringify({ ...report, technologies: [{ ...report.technologies[0], ref: "invented" }] }),
      items,
    ),
  ).toBeNull();
});
test("malformed AI result does not overwrite the previous report", async () => {
  const h = harness();
  h.deps.generate = async () => ({ ok: true, text: "broken", model: "m", host: "h" });
  expect((await refreshTrends(h.deps, options)).ok).toBe(false);
  expect(h.published()).toBe("last good");
});
test("unconfirmed save reports uncertainty without resending", async () => {
  const h = harness();
  h.deps.finish = async () => false;
  const result = await refreshTrends(h.deps, options);
  expect(!result.ok && result.code).toBe("save_unconfirmed");
  expect(h.calls.filter((call) => call === "generate")).toHaveLength(1);
});
test("oversize radar is bounded before any inference", async () => {
  const h = harness();
  h.deps.loadItems = async () => Array.from({ length: 51 }, () => target);
  const result = await refreshTrends(h.deps, options);
  expect(!result.ok && result.code).toBe("item_cap");
  expect(h.calls).not.toContain("generate");
});
test("compact context retains all 50 references even with long descriptions", () => {
  const many = Array.from({ length: 50 }, (_, index) => ({
    ...target,
    id: `item-${index}`,
    description: "x".repeat(600),
    rationale: "y".repeat(600),
  }));
  const prompt = trendsPrompt(many);
  for (const item of many) expect(prompt).toContain(`"ref":"${item.id}"`);
  expect(prompt.length).toBeLessThan(50000);
});
test("unknown provider outcome prevents a second user request from spending", async () => {
  const h = harness();
  let paused = false;
  let generated = 0;
  h.deps.claim = async () =>
    paused ? { ok: false, code: "unknown_outcome" } : { ok: true, token: "lease" };
  h.deps.generate = async () => {
    generated++;
    return { ok: false, code: "usage_unrecorded", error: "unsettled" };
  };
  h.deps.finish = async (_token, result) => {
    paused = result.error === "unknown_outcome";
    return true;
  };
  await refreshTrends(h.deps, options);
  const second = await refreshTrends(h.deps, { ...options, requestId: "trends-new-request" });
  expect(!second.ok && second.code).toBe("unknown_outcome");
  expect(generated).toBe(1);
});

describe("trendChanges", () => {
  const tech = (ref: string, suggestedRing: "adopt" | "trial" | "assess" | "hold") => ({
    ref,
    benefit: "b",
    currentState: "c",
    future: "f",
    radarSuitability: "r",
    suggestedRing,
    ringReason: "w",
    applications: ["a"],
  });
  test("ring moves, newly covered and dropped technologies", () => {
    const report = {
      summary: "s",
      technologies: [tech("a", "adopt"), tech("b", "trial"), tech("c", "hold")],
    };
    expect(trendChanges(report, { a: "adopt", b: "assess", d: "hold" })).toEqual({
      ringChanged: [{ ref: "b", from: "assess", to: "trial" }],
      intoHold: [],
      outOfHold: [],
      added: ["c"],
      removed: ["d"],
    });
    const later = { summary: "s", technologies: [tech("a", "hold"), tech("b", "assess")] };
    const c = trendChanges(later, { a: "adopt", b: "hold" });
    expect(c.intoHold).toEqual(["a"]);
    expect(c.outOfHold).toEqual(["b"]);
  });
  test("missing previous is accepted as null", () => {
    const s = parseTrendsState({
      report: null,
      updatedAt: null,
      period: null,
      paused: null,
      running: false,
      weeklyEnabled: true,
    });
    expect(s?.previous).toBeNull();
  });
});
