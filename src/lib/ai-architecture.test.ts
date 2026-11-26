import { describe, expect, test } from "bun:test";
import {
  ARCHITECTURE_ASSISTANTS,
  adrText,
  anonymousCandidates,
  cleanDraftSuggestion,
  duplicateCandidates,
  groupQuestions,
  impactFacts,
  impactIsEmpty,
  knownMatches,
  ownerCandidates,
  ownerScore,
  requestIdFrom,
  resolvePicks,
  similarity,
  squash,
  words,
} from "./ai-architecture";
import { FEATURES } from "./features";

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const U3 = "33333333-3333-4333-8333-333333333333";
const SYSTEM = "00000000-0000-0000-0000-000000000000";

describe("registration", () => {
  test("each assistant has its own AI switch, off by default, depending on AI services", () => {
    for (const key of ARCHITECTURE_ASSISTANTS) {
      const f = FEATURES.find((x) => x.key === key);
      expect(f, key).toBeDefined();
      expect(f!.group).toBe("ai");
      expect(f!.defaultOn).toBe(false);
      expect(f!.dependsOn).toEqual(["ai"]);
      expect(f!.serverFns).toHaveLength(1);
    }
  });
  test("the staged SQL registers exactly these switches, installed off", async () => {
    const sql = await Bun.file(
      new URL("../../drizzle/migrations/0154_ai_architecture_assistants.sql", import.meta.url),
    ).text();
    for (const key of ARCHITECTURE_ASSISTANTS) {
      expect(sql).toContain(`('${key}',false,false,ARRAY['ai'],'{}')`);
      expect(sql).toMatch(new RegExp(`\\('${key}',false,'(signed_in|admins)'`));
    }
    // Only registry and flag rows: no tables, functions or policies.
    expect(sql).not.toMatch(/CREATE|ALTER|DROP|GRANT|DELETE|UPDATE/i);
  });
});

describe("ADR text", () => {
  test("joins filled sections in order", () => {
    expect(
      adrText({ title: " T ", context: "", decision: "D", consequences: "C", alternatives: "" }),
    ).toBe("T\n\nD\n\nC");
  });
});

describe("impact facts", () => {
  const items = [
    { id: "a", name: "Alpha", ring: "trial" },
    { id: "b", name: "Beta", ring: "adopt" },
    { id: "c", name: "Gamma", ring: "hold" },
  ];
  const base = {
    item: { id: "a", name: "Alpha", ring: "trial" as const, teamsUsing: "Payments" },
    toRing: "hold" as const,
    items,
    teams: [
      { status: "using", teams: { name: "Platform" } },
      { status: "evaluating", teams: null },
    ],
    requests: [
      { kind: "move", status: "pending", created_at: "2026-11-01T10:00:00Z" },
      { kind: "edit", status: "rejected", created_at: "2026-10-01T10:00:00Z" },
    ],
    stewardship: [
      { item_id: "a", relations: [{ target: "b", type: "integrates_with" }, { target: 5 }] },
      { item_id: "c", relations: [{ target: "a", type: "replaced_by" }] },
      { item_id: "b", relations: "broken" },
    ],
  };
  test("collects teams, open requests, own relations and incoming links", () => {
    const f = impactFacts(base);
    expect(f.teams).toEqual([
      { name: "Platform", status: "using" },
      { name: "Team", status: "evaluating" },
    ]);
    expect(f.teamsNote).toBe("Payments");
    expect(f.openRequests).toEqual([{ kind: "move", status: "pending", created: "2026-11-01" }]);
    expect(f.relations).toEqual([{ type: "integrates_with", with: "Beta", withRing: "adopt" }]);
    expect(f.linkedFrom).toEqual([{ type: "replaced_by", from: "Gamma", fromRing: "hold" }]);
    expect(impactIsEmpty(f)).toBe(false);
  });
  test("a technology nothing depends on is empty", () => {
    const f = impactFacts({
      ...base,
      item: { ...base.item, teamsUsing: "" },
      teams: [],
      requests: [],
      stewardship: [],
    });
    expect(impactIsEmpty(f)).toBe(true);
  });
});

describe("duplicate detection", () => {
  test("names are compared without punctuation, case or a js suffix", () => {
    expect(squash("Node.js")).toBe(squash("NodeJS"));
    expect(squash("Node JS")).toBe("node");
    expect(words("The React 18 framework, v2.1")).toEqual(["react"]);
  });
  test("the same product under another spelling scores 1", () => {
    expect(
      similarity({ name: "PostgreSQL", description: "" }, { name: "postgresql", description: "" }),
    ).toBe(1);
  });
  test("a contained name scores high, an unrelated one low", () => {
    expect(
      similarity({ name: "Grafana Loki", description: "" }, { name: "Loki", description: "" }),
    ).toBeGreaterThanOrEqual(0.8);
    expect(
      similarity(
        { name: "Kafka", description: "event streaming" },
        { name: "Figma", description: "design" },
      ),
    ).toBeLessThan(0.35);
  });
  test("descriptions lift an overlapping product with another name", () => {
    const s = similarity(
      { name: "Redpanda", description: "Kafka compatible event streaming platform" },
      { name: "Apache Kafka", description: "Distributed event streaming platform" },
    );
    expect(s).toBeGreaterThanOrEqual(0.35);
  });
  test("candidates come best first, above the threshold, capped", () => {
    const c = duplicateCandidates(
      { name: "Kubernetes", description: "" },
      [
        { name: "Kubernetes", ring: "adopt" },
        { name: "Figma", ring: "trial" },
        { name: "Kubernetes Dashboard", ring: "assess" },
      ],
      [
        { name: "kubernetes", description: "" },
        { name: "", description: "" },
      ],
      2,
    );
    expect(c.map((x) => `${x.kind}:${x.name}`)).toEqual([
      "technology:Kubernetes",
      "request:kubernetes",
    ]);
  });
  test("AI matches must name a known candidate", () => {
    expect(
      knownMatches(
        [
          { name: " kubernetes ", relation: "same", why: "x" },
          { name: "Nomad", relation: "related", why: "y" },
        ],
        ["Kubernetes"],
      ),
    ).toEqual([{ name: "Kubernetes", relation: "same", why: "x" }]);
  });
});

describe("request writer", () => {
  const sections = [
    { id: "tools", name: "Tools" },
    { id: "platforms", name: "Platforms" },
  ];
  test("maps a section name to its id and clamps lengths", () => {
    const v = cleanDraftSuggestion(
      {
        name: ` ${"n".repeat(200)} `,
        quadrant: "platforms ",
        ring: "trial",
        description: "d",
        opportunities: "o",
        reason: "r".repeat(6000),
        stillMissing: Array.from({ length: 12 }, (_, i) => `m${i}`),
      },
      sections,
    );
    expect(v.name).toHaveLength(150);
    expect(v.quadrant).toBe("platforms");
    expect(v.reason).toHaveLength(5000);
    expect(v.stillMissing).toHaveLength(8);
  });
  test("an unknown section is left for the requester and a bad ring becomes assess", () => {
    const v = cleanDraftSuggestion(
      {
        name: "X",
        quadrant: "Nowhere",
        ring: "later" as never,
        description: "",
        opportunities: "",
        reason: "",
        stillMissing: [],
      },
      sections,
    );
    expect(v.quadrant).toBe("");
    expect(v.ring).toBe("assess");
  });
});

describe("committee questions", () => {
  test("groups by theme in a fixed order and caps the total", () => {
    const g = groupQuestions(
      [
        { theme: "exit", question: "Q1", why: "" },
        { theme: "security", question: "Q2", why: "" },
        { theme: "exit", question: "Q3", why: "" },
        { theme: "cost", question: "Q4", why: "" },
      ],
      3,
    );
    expect(g.map((x) => [x.theme, x.questions.map((q) => q.question)])).toEqual([
      ["security", ["Q2"]],
      ["exit", ["Q1", "Q3"]],
    ]);
    expect(g[0]!.label).toBe("Security and data");
  });
  test("reads a request id from a pasted link", () => {
    expect(
      requestIdFrom("https://radar.e20e.tools/requests/0F2D1C3B-1111-4222-8333-444455556666?x=1"),
    ).toBe("0f2d1c3b-1111-4222-8333-444455556666");
    expect(requestIdFrom("not a request")).toBe("");
  });
});

describe("owner suggestion", () => {
  const today = "2026-11-26";
  test("recent edits weigh more than old ones", () => {
    const s = { edits: 1, requests: 0, ownsRelated: 0, ownsTeamUsing: 0 };
    expect(ownerScore({ ...s, lastEdit: "2026-10-01" }, today)).toBe(4);
    expect(ownerScore({ ...s, lastEdit: "2026-01-01" }, today)).toBe(3);
    expect(ownerScore({ ...s, lastEdit: "2024-01-01" }, today)).toBe(2);
    expect(ownerScore({ ...s, edits: 50, lastEdit: "" }, today)).toBe(20);
  });
  test("ranks people from edits, requests and related ownership; skips system, owner and bad ids", () => {
    const c = ownerCandidates(
      {
        itemId: "a",
        edits: [
          { actor: U1, created_at: "2026-11-20T00:00:00Z" },
          { actor: U1, created_at: "2026-02-01T00:00:00Z" },
          { actor: SYSTEM, created_at: "2026-11-20T00:00:00Z" },
          { actor: null, created_at: "2026-11-20T00:00:00Z" },
          { actor: "not-a-uuid", created_at: "2026-11-20T00:00:00Z" },
        ],
        requests: [{ user_id: U2 }],
        relatedOwners: [U2, U3, null],
        teamOwners: [U3],
        exclude: [SYSTEM, U3],
      },
      today,
    );
    expect(c.map((x) => x.userId)).toEqual([U1, U2]);
    expect(c[0]).toMatchObject({ edits: 2, lastEdit: "2026-11-20", score: 6 });
    expect(c[1]).toMatchObject({ requests: 1, ownsRelated: 1, score: 5 });
  });
  test("the AI sees labels and counts only", () => {
    const anon = anonymousCandidates([
      { edits: 2, lastEdit: "", requests: 0, ownsRelated: 1, ownsTeamUsing: 0 },
    ]);
    expect(anon).toEqual([
      {
        label: "Candidate 1",
        editsToThisTechnology: 2,
        lastEdit: "never",
        requestsAboutIt: 0,
        ownsRelatedTechnologies: 1,
        ownsTeamsUsingIt: 0,
      },
    ]);
    expect(JSON.stringify(anon)).not.toMatch(/[0-9a-f]{8}-/);
  });
  test("picks map back by label; unknown and repeated labels are dropped", () => {
    const r = resolvePicks(
      [
        { candidate: "Candidate 2", why: "b" },
        { candidate: "candidate 2", why: "again" },
        { candidate: "Candidate 9", why: "none" },
        { candidate: "Alice", why: "name" },
        { candidate: "Candidate 1", why: "a" },
      ],
      ["first", "second"],
    );
    expect(r).toEqual([
      { candidate: "second", why: "b" },
      { candidate: "first", why: "a" },
    ]);
  });
});
