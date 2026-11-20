import { describe, expect, it } from "vitest";

import {
  asCandidates,
  asReviews,
  candidateKey,
  itemDecision,
  reviewKey,
  suggestionsCsv,
  suggestionsTable,
  type SuggestRow,
} from "./ai-suggest";

const row: SuggestRow = {
  id: "00000000-0000-4000-8000-000000000001",
  kind: "monthly_candidates",
  period: "2026-11",
  status: "draft",
  content: {
    summary: "s",
    candidates: [
      {
        name: "Tool=X",
        quadrant: "Tools",
        ring: "assess",
        maturity: "growing",
        reason: "r",
        source: "s",
      },
    ],
  },
  item_status: { "c:Tool=X": "accepted" },
  model: "m",
  created_at: "2026-11-01T00:00:00Z",
  scheduled: true,
};

describe("ai-suggest helpers", () => {
  it("parses candidate and review content, rejecting other shapes", () => {
    expect(asCandidates(row.content)?.candidates).toHaveLength(1);
    expect(asReviews(row.content)).toBeNull();
    expect(asCandidates(null)).toBeNull();
    expect(asReviews({ reviews: [] })).toEqual({ summary: "", reviews: [] });
  });

  it("builds stable item keys and reads decisions", () => {
    expect(candidateKey({ name: "Tool=X" })).toBe("c:Tool=X");
    expect(reviewKey({ ref: "abc" })).toBe("r:abc");
    expect(itemDecision(row, "c:Tool=X")).toBe("accepted");
    expect(itemDecision(row, "c:other")).toBeUndefined();
    expect(itemDecision({ ...row, item_status: null }, "c:Tool=X")).toBeUndefined();
  });

  it("exports formula-safe CSV covering both sections", () => {
    const reviewRow: SuggestRow = {
      ...row,
      kind: "monthly_ring_review",
      content: {
        summary: "s",
        reviews: [
          {
            ref: "id1",
            name: "=evil",
            current: "trial",
            suggested: "hold",
            action: "move",
            reason: "old",
            source: "s",
          },
        ],
      },
      item_status: null,
    };
    const csv = suggestionsCsv([row, reviewRow]);
    const lines = csv.split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("Section");
    expect(lines[1]).toContain("New candidate");
    expect(lines[1]).toContain("accepted");
    expect(lines[2]).toContain("Ring move");
    // Formula neutralization: leading = must be prefixed.
    expect(lines[2]).toContain("'=evil");
  });

  it("shares all nine report fields and decisions with Excel, without splitting cell contents", () => {
    const table = suggestionsTable([
      {
        ...row,
        content: {
          candidates: [
            {
              name: 'Tool, "quoted"',
              quadrant: "Tools",
              ring: "assess",
              maturity: "growing",
              reason: "First line\nSecond line",
              source: "Official, documentation",
            },
          ],
        },
        item_status: { 'c:Tool, "quoted"': "dismissed" },
      },
      {
        ...row,
        kind: "monthly_ring_review",
        content: {
          reviews: [
            {
              ref: "local",
              name: "Existing tool",
              current: "trial",
              suggested: "hold",
              action: "move",
              reason: "Maintenance ended",
              source: "Release notes",
            },
          ],
        },
        item_status: { "r:local": "accepted" },
      },
    ]);
    expect(table.headers).toHaveLength(9);
    expect(table.rows).toEqual([
      [
        "New candidate",
        'Tool, "quoted"',
        "Tools",
        "",
        "assess",
        "growing",
        "First line\nSecond line",
        "Official, documentation",
        "dismissed",
      ],
      [
        "Ring move",
        "Existing tool",
        "",
        "trial",
        "hold",
        "",
        "Maintenance ended",
        "Release notes",
        "accepted",
      ],
    ]);
    expect(suggestionsTable([]).rows).toEqual([]);
  });
});
