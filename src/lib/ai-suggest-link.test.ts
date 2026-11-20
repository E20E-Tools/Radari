import { describe, expect, it } from "vitest";
import { compareWithLinked, linkedSuggestFor, type SuggestRow } from "./ai-suggest";

const base = { status: "draft", model: "m", scheduled: true };
const older: SuggestRow = {
  ...base,
  id: "1",
  kind: "monthly_ring_review",
  period: "2026-09",
  created_at: "2026-09-01T00:00:00Z",
  item_status: null,
  content: {
    reviews: [
      {
        ref: "iceberg",
        name: "Apache Iceberg",
        current: "assess",
        suggested: "assess",
        action: "keep",
        reason: "old",
        source: "s",
      },
    ],
  },
};
const newer: SuggestRow = {
  ...base,
  id: "2",
  kind: "monthly_ring_review",
  period: "2026-10",
  created_at: "2026-10-01T00:00:00Z",
  item_status: { "r:iceberg": "accepted" },
  content: {
    reviews: [
      {
        ref: "iceberg",
        name: "Apache Iceberg",
        current: "assess",
        suggested: "trial",
        action: "move",
        reason: "new",
        source: "s",
      },
    ],
  },
};
const cand: SuggestRow = {
  ...base,
  id: "3",
  kind: "monthly_candidates",
  period: "2026-10",
  created_at: "2026-10-02T00:00:00Z",
  item_status: null,
  content: {
    candidates: [
      {
        name: "OpenShift",
        quadrant: "Platforms & Infrastructure",
        ring: "assess",
        maturity: null,
        reason: "r",
        source: "s",
      },
    ],
  },
};

describe("linking placement to AI Suggest", () => {
  it("uses the newest ring review for an existing technology, with its decision", () => {
    const l = linkedSuggestFor([older, newer], { id: "iceberg", name: "x" });
    expect(l).toMatchObject({
      source: "move",
      ring: "trial",
      period: "2026-10",
      decision: "accepted",
      quadrant: null,
    });
  });
  it("matches a candidate by name regardless of case and spacing", () => {
    expect(linkedSuggestFor([cand], { name: "  openshift " })).toMatchObject({
      source: "candidate",
      ring: "assess",
    });
  });
  it("returns nothing when AI Suggest never mentioned the technology", () => {
    expect(linkedSuggestFor([older, newer, cand], { id: "k8s", name: "Kubernetes" })).toBeNull();
  });
  it("compares ring and quadrant by id or display name", () => {
    const l = linkedSuggestFor([cand], { name: "OpenShift" })!;
    const names = (id: string) => (id === "platforms" ? ["Platforms & Infrastructure"] : []);
    expect(compareWithLinked({ ring: "assess", quadrant: "platforms" }, l, names)).toEqual({
      ring: true,
      quadrant: true,
    });
    expect(compareWithLinked({ ring: "adopt", quadrant: "data" }, l, names)).toEqual({
      ring: false,
      quadrant: false,
    });
  });
  it("leaves quadrant unknown for ring reviews", () => {
    const l = linkedSuggestFor([newer], { id: "iceberg", name: "" })!;
    expect(compareWithLinked({ ring: "trial", quadrant: "data" }, l, () => [])).toEqual({
      ring: true,
      quadrant: null,
    });
  });
});
