import { describe, expect, it } from "bun:test";
import {
  keyFacts,
  lastChange,
  missingLine,
  ringVerdict,
  shouldUse,
  techPageTabs,
  type TabInput,
} from "./tech-summary";

describe("ring verdict", () => {
  it("gives one sentence per ring", () => {
    expect(ringVerdict("assess", "Assess")).toBe(
      "Assess — explore it in a small trial before any project commitment",
    );
    expect(ringVerdict("adopt", "Adopt")).toMatch(/^Adopt — /);
    expect(ringVerdict("trial", "Trial")).toMatch(/^Trial — /);
    expect(ringVerdict("hold", "Hold")).toMatch(/^Hold — don't start new work/);
  });
});

describe("key facts", () => {
  it("hides empty values and counts them as missing", () => {
    const r = keyFacts({
      techChampion: "Platform",
      license: " ",
      securityStatus: "",
      nextReviewDate: "2026-12-01",
      documentationUrl: "",
    });
    expect(r.facts.map((f) => f.key)).toEqual(["owner", "review"]);
    expect(r.missing).toBe(3);
    expect(missingLine(r.missing)).toBe("3 details missing — Edit to complete");
  });
  it("no missing line when complete; singular wording", () => {
    expect(missingLine(0)).toBeNull();
    expect(missingLine(1)).toBe("1 detail missing — Edit to complete");
  });
  it("only safe documentation links are clickable", () => {
    const r = keyFacts({ documentationUrl: "javascript:alert(1)" } as never);
    expect(r.facts[0]!.url).toBeNull();
  });
});

describe("should I use it", () => {
  it("lists filled guidance, else falls back to the rationale", () => {
    expect(
      shouldUse({ whenToUse: "APIs", rationale: "x" } as never).fields.map((f) => f.key),
    ).toEqual(["whenToUse"]);
    expect(shouldUse({ rationale: "Because" } as never)).toEqual({
      fields: [],
      useRationale: true,
    });
    expect(shouldUse({} as never).useRationale).toBe(false);
  });
});

describe("last change", () => {
  it("uses the newest entry and the ring it came from", () => {
    const h = [
      { date: "2025-01-01", ring: "assess", note: "" },
      { date: "2026-02-01", ring: "trial", note: "Pilot ok" },
    ] as never;
    expect(lastChange(h)).toEqual({
      date: "2026-02-01",
      from: "assess",
      to: "trial",
      note: "Pilot ok",
    });
    expect(lastChange([])).toBeNull();
  });
});

describe("full page tabs by role", () => {
  const base: TabInput = {
    canEdit: false,
    signedIn: false,
    hasGuidance: false,
    hasDetails: false,
    hasUsage: false,
    hasGovernance: false,
    discussionAllowed: true,
  };
  it("guest with an empty technology sees Overview and Journey", () => {
    expect(techPageTabs(base)).toEqual(["overview", "journey"]);
  });
  it("editors also get Guidance and Details to complete them", () => {
    expect(techPageTabs({ ...base, canEdit: true, signedIn: true })).toEqual([
      "overview",
      "journey",
      "guidance",
      "details",
      "discussion",
    ]);
  });
  it("discussion needs sign-in and the feature", () => {
    expect(techPageTabs({ ...base, signedIn: true, discussionAllowed: false })).not.toContain(
      "discussion",
    );
    expect(techPageTabs({ ...base, signedIn: false })).not.toContain("discussion");
  });
  it("content-driven tabs appear for visitors", () => {
    expect(
      techPageTabs({ ...base, hasGuidance: true, hasUsage: true, hasGovernance: true }),
    ).toEqual(["overview", "journey", "guidance", "usage", "governance"]);
  });
});
