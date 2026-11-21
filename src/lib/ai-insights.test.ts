import { describe, expect, test } from "bun:test";
import {
  GENERAL_KNOWLEDGE_SOURCE,
  formatRunTime,
  parseCandidates,
  parseInsight,
  parseMoveDetails,
  parseReviews,
  periodOf,
} from "./ai-insights";
import type { AssistantItem } from "./assistant-context";

const item = (id: string, name: string, ring: AssistantItem["ring"]): AssistantItem => ({
  id,
  name,
  nameAr: "",
  quadrant: "tools",
  ring,
  description: "",
  descriptionAr: "",
  rationale: "",
  rationaleAr: "",
  tags: [],
});
const items = [item("docker", "Docker", "adopt"), item("kafka", "Apache Kafka", "trial")];

describe("parseInsight", () => {
  test("includes benefits, radar suitability and bounded practical applications", () => {
    const result = parseInsight(
      JSON.stringify({
        overview: "Docker",
        benefit: "Reproducible builds",
        radarSuitability: "Keep on radar",
        applications: ["CI", "Local development", "Testing", "Packaging", "Extra", 42],
      }),
    );
    expect(result?.benefit).toBe("Reproducible builds");
    expect(result?.radarSuitability).toBe("Keep on radar");
    expect(result?.applications).toEqual(["CI", "Local development", "Testing", "Packaging"]);
  });
  test("keeps valid ring and maturity, clamps confidence", () => {
    const r = parseInsight(
      'x {"overview":"o","maturity":"Mature","suggestedRing":"adopt","confidence":7} y',
    );
    expect(r?.maturity).toBe("mature");
    expect(r?.suggestedRing).toBe("adopt");
    expect(r?.confidence).toBe(1);
  });
  test("rejects an invalid ring", () => {
    expect(parseInsight('{"overview":"o","suggestedRing":"core"}')?.suggestedRing).toBeNull();
  });
  test("needs an overview", () => {
    expect(parseInsight('{"market":"m"}')).toBeNull();
  });
});

describe("parseCandidates", () => {
  test("drops technologies already on the radar and duplicates", () => {
    const r = parseCandidates(
      JSON.stringify({
        candidates: [
          { name: "docker", ring: "trial", quadrant: "tools" },
          { name: "Bun", ring: "assess", quadrant: "tools" },
          { name: "bun", ring: "assess", quadrant: "tools" },
          { name: "X", ring: "nope", quadrant: "tools" },
        ],
      }),
      items,
      ["tools", "data"],
    );
    expect(r?.candidates.map((c) => c.name)).toEqual(["Bun"]);
  });
  test("caps at 8 candidates and fixes unknown quadrants", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      name: `T${i}`,
      ring: "assess",
      quadrant: "zzz",
    }));
    const r = parseCandidates(JSON.stringify({ candidates: many }), items, ["tools"]);
    expect(r?.candidates.length).toBe(8);
    expect(r?.candidates[0]?.quadrant).toBe("tools");
  });
});

describe("parseReviews", () => {
  test("derives move/keep from the real current ring and ignores unknown refs", () => {
    const r = parseReviews(
      JSON.stringify({
        reviews: [
          { ref: "docker", suggested: "adopt" },
          { ref: "kafka", suggested: "adopt" },
          { ref: "ghost", suggested: "hold" },
        ],
      }),
      items,
    );
    expect(r?.reviews).toHaveLength(2);
    expect(r?.reviews[0]).toMatchObject({
      ref: "kafka",
      current: "trial",
      suggested: "adopt",
      action: "move",
    });
    expect(r?.reviews[1]).toMatchObject({ ref: "docker", action: "keep" });
  });
});

describe("recommendation source", () => {
  test("candidates keep a named source and default to general knowledge only", () => {
    const r = parseCandidates(
      JSON.stringify({
        candidates: [
          { name: "Bun", ring: "assess", quadrant: "tools", source: "Bun 1.0 release" },
          { name: "Zig", ring: "assess", quadrant: "tools" },
        ],
      }),
      items,
      ["tools"],
    );
    expect(r?.candidates[0]?.source).toBe("Bun 1.0 release");
    expect(r?.candidates[1]?.source).toBe(GENERAL_KNOWLEDGE_SOURCE);
  });

  test("reviews default to general knowledge only when no source is given", () => {
    const r = parseReviews(
      JSON.stringify({ reviews: [{ ref: "kafka", suggested: "adopt" }] }),
      items,
    );
    expect(r?.reviews[0]?.source).toBe(GENERAL_KNOWLEDGE_SOURCE);
  });
});

test("periodOf is the UTC month", () => {
  expect(periodOf(new Date("2026-10-31T23:30:00Z"))).toBe("2026-10");
});

describe("formatRunTime", () => {
  test("shows the run time in Riyadh, three hours ahead of UTC", () => {
    const en = formatRunTime("2026-10-15T12:49:00Z");
    expect(en).toContain("15:49");
    expect(en).not.toContain("12:49");
    expect(en).toContain("October");
  });

  test("rolls over to the next day in Riyadh", () => {
    const en = formatRunTime("2026-10-15T22:30:00Z");
    expect(en).toContain("01:30");
    expect(en).toContain("16 October");
  });
});

describe("ring review details", () => {
  const items = [
    { id: "k8s", name: "Kubernetes", quadrant: "platforms", ring: "trial", tags: [] },
    { id: "jq", name: "jq", quadrant: "tools", ring: "adopt", tags: [] },
  ] as never;
  test("moves keep evidence, risks, impact and confidence; stays drop them", () => {
    const raw = JSON.stringify({
      summary: "s",
      reviews: [
        {
          ref: "k8s",
          suggested: "adopt",
          reason: "Mature",
          source: "CNCF graduation",
          details: {
            evidence: "Graduated project",
            risks: "Ops skills",
            impact: "Default platform",
            confidence: "high",
          },
        },
        { ref: "jq", suggested: "adopt", reason: "Fine", source: "x", details: { evidence: "e" } },
      ],
    });
    const r = parseReviews(raw, items)!;
    expect(r.reviews[0]!.details).toEqual({
      evidence: "Graduated project",
      risks: "Ops skills",
      impact: "Default platform",
      confidence: "high",
    });
    expect(r.reviews[1]!.details).toBeUndefined();
  });
  test("unknown confidence is low; empty details are dropped", () => {
    expect(parseMoveDetails({ evidence: "e", confidence: "certain" })!.confidence).toBe("low");
    expect(parseMoveDetails({ confidence: "high" })).toBeNull();
  });
});
