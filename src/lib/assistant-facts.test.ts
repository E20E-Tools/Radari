import { describe, expect, test } from "bun:test";
import { checkAiScope } from "./ai-protection";
import { normalizeItem, retrieve } from "./assistant-context";
import { assistantContext, attachFacts, factNames, type FactSources } from "./assistant-facts";

const TODAY = "2026-11-20";
const base = (id: string, o: Record<string, unknown>) => ({
  ring: "adopt",
  quadrant: "tools",
  tags: [],
  description: "",
  rationale: "",
  history: [],
  ...o,
});
const empty: FactSources = {};

describe("attachFacts", () => {
  test("keeps only page-visible fields, bounded and without control characters", () => {
    const raw = base("k8s", {
      name: "Kubernetes",
      status: "moved-in",
      techChampion: "Sara Alharbi\u0000",
      teamsUsing: "Platform",
      license: "Apache-2.0",
      securityStatus: "Approved",
      whenToUse: "x".repeat(2000),
      whenNotToUse: "Small static sites",
      recommendedAlternative: "Nomad",
      email: "sara@corp.example",
      creatorId: "5eaebf2c-18e0-44b2-aae6-8ee22b70dd69",
    });
    const item = attachFacts(normalizeItem("k8s", raw as never)!, raw, empty, TODAY);
    expect(item.facts).toMatchObject({
      status: "moved-in",
      champion: "Sara Alharbi",
      teamsUsing: "Platform",
      license: "Apache-2.0",
      security: "Approved",
      whenNotToUse: "Small static sites",
      alternative: "Nomad",
    });
    expect(item.facts?.whenToUse?.length).toBeLessThanOrEqual(400);
    const json = JSON.stringify(item);
    expect(json).not.toContain("sara@corp.example");
    expect(json).not.toContain("5eaebf2c");
  });

  test("marks overdue reviews and days until the next one", () => {
    const late = base("a", { name: "A", nextReviewDate: "2026-11-01" });
    const soon = base("b", { name: "B", nextReviewDate: "2026-11-30" });
    expect(attachFacts(normalizeItem("a", late as never)!, late, empty, TODAY).facts).toMatchObject(
      { nextReview: "2026-11-01", review: "overdue by 19 days" },
    );
    expect(attachFacts(normalizeItem("b", soon as never)!, soon, empty, TODAY).facts).toMatchObject(
      { review: "due in 10 days" },
    );
  });

  test("uses stewardship, status dates, the latest change and the approved assessment", () => {
    const raw = base("pg", { name: "PostgreSQL", ring: "adopt" });
    const sources: FactSources = {
      updatedAt: "2026-11-18T09:00:00Z",
      stewardship: {
        owner_team: "Data",
        criticality: "high",
        next_review: "2027-02-16",
        last_reviewed: "2026-11-18",
        plan_kind: "none",
        sunset_date: null,
      },
      dates: { first_seen_at: "2026-01-02T00:00:00Z", last_reviewed_at: "2026-11-18T00:00:00Z" },
      lastChange: {
        created_at: "2026-11-10T12:00:00Z",
        operation: "update",
        before: { ring: "trial" },
        after: { ring: "adopt" },
        reason: "Committee: Q4 review, decision 1a2b3c4d: proven in production",
        source: "manage",
      },
      assessment: { weighted_score: 4.2, status: "approved", updated_at: "2026-10-01T00:00:00Z" },
    };
    const facts = attachFacts(normalizeItem("pg", raw as never)!, raw, sources, TODAY).facts!;
    expect(facts).toMatchObject({
      ownerTeam: "Data",
      criticality: "high",
      nextReview: "2027-02-16",
      lastReviewed: "2026-11-18",
      lastUpdated: "2026-11-18",
      firstSeen: "2026-01-02",
      assessment: "4.2 / 5 (approved 2026-10-01)",
    });
    expect(facts.lastChange).toEqual({
      date: "2026-11-10",
      what: "ring trial → adopt",
      reason: "Committee: Q4 review, decision 1a2b3c4d: proven in production",
    });
  });

  test("keeps the three most recent history entries, newest first", () => {
    const raw = base("x", {
      name: "X",
      history: [
        { date: "2025-01", ring: "assess", note: "one" },
        { date: "2025-06", ring: "trial", note: "two" },
        { date: "2026-01", ring: "adopt", note: "three" },
        { date: "2026-06", ring: "adopt", note: "four" },
      ],
    });
    const facts = attachFacts(normalizeItem("x", raw as never)!, raw, empty, TODAY).facts!;
    expect(facts.history?.map((h) => h.note)).toEqual(["four", "three", "two"]);
  });
});

describe("assistantContext", () => {
  const mk = (id: string, o: Record<string, unknown>) => {
    const raw = base(id, o);
    return attachFacts(normalizeItem(id, raw as never)!, raw, empty, TODAY);
  };
  const all = [
    mk("k8s", { name: "Kubernetes", techChampion: "Sara Alharbi", nextReviewDate: "2026-11-01" }),
    mk("pg", { name: "PostgreSQL", techChampion: "Omar Alghamdi", nextReviewDate: "2027-05-17" }),
    mk("go", { name: "Go", techChampion: "Sara Alharbi" }),
  ];

  test("lists every technology in the catalog but details only the relevant ones", () => {
    const ctx = assistantContext(all, [all[1]!]);
    expect(ctx.catalog.split("\n")).toHaveLength(3);
    expect(ctx.catalog).toContain('"ref":"k8s"');
    expect(ctx.catalog).toContain("overdue by 19 days");
    expect(ctx.details).toContain('"ref":"pg"');
    expect(ctx.details).not.toContain('"ref":"k8s"');
  });

  test("stays within the size budget", () => {
    const many = Array.from({ length: 400 }, (_, i) =>
      mk(`t${i}`, {
        name: `Tech ${i}`,
        techChampion: "Someone Long Name",
        whenToUse: "y".repeat(300),
      }),
    );
    const ctx = assistantContext(many, many.slice(0, 30), { details: 6000, catalog: 8000 });
    expect(ctx.details.length).toBeLessThanOrEqual(6000);
    expect(ctx.catalog.length).toBeLessThanOrEqual(8000);
    expect(ctx.catalogTruncated).toBe(true);
  });

  test("champion names make people questions retrievable and in scope", () => {
    const names = factNames(all);
    expect(names).toContain("Sara Alharbi");
    expect(
      retrieve("What does Sara Alharbi own?", all)
        .map((i) => i.id)
        .sort(),
    ).toEqual(["go", "k8s"]);
    expect(checkAiScope("What does Sara Alharbi look after?", names)).toBeNull();
  });
});

describe("governance questions are in scope", () => {
  test.each([
    "Who is the owner of Kubernetes?",
    "Which technologies are overdue for review?",
    "When was PostgreSQL last approved?",
    "What did the committee decide last month?",
  ])("%s", (q) => expect(checkAiScope(q, [])).toBeNull());

  test("unrelated questions are still refused", () => {
    expect(checkAiScope("Who won the football match?", [])).toBe("off_topic");
    expect(checkAiScope("Write me a poem about the owner of the review", [])).toBe("off_topic");
  });
});

describe("systemPrompt with facts", () => {
  test("puts the catalog inside the untrusted data block and states today's date", async () => {
    const { systemPrompt } = await import("./assistant-context");
    const p = systemPrompt({
      title: "R",
      lang: "en",
      categories: "",
      context: '{"ref":"pg"}',
      catalog: '{"ref":"k8s","review":"overdue by 19 days"}',
      today: TODAY,
      hasEvidence: false,
    });
    const end = p.lastIndexOf("</radar_data>");
    expect(p.indexOf("overdue by 19 days")).toBeGreaterThan(p.indexOf("<radar_data>"));
    expect(p.indexOf("overdue by 19 days")).toBeLessThan(end);
    expect(p).toContain(`Today is ${TODAY}`);
    expect(p).toContain("champion");
    // Unknown technologies are still reported as not listed.
    expect(p).toContain("not listed on the radar");
  });
});
