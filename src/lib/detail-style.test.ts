import { describe, expect, it } from "vitest";
import {
  daysUntilReview,
  detailActions,
  insightVisibility,
  parsePersonalDetailStyle,
  resolveDetailStyle,
  reviewCountdown,
} from "./detail-style";
import { parsePrefs } from "./design-theme";
import { fitLabel, labelRoom } from "@/components/radar/styles/geometry";

const today = new Date(2026, 10, 6, 23, 30); // 6 Nov 2026, late evening local

describe("details panel style resolution", () => {
  it("personal → site default → classic", () => {
    expect(resolveDetailStyle("bento", "drawer")).toBe("bento");
    expect(resolveDetailStyle("site", "drawer")).toBe("drawer");
    expect(resolveDetailStyle("site", "nope")).toBe("classic");
    expect(resolveDetailStyle(undefined, undefined)).toBe("classic");
  });
  it("unknown personal values fall back to site", () => {
    expect(parsePersonalDetailStyle("mission")).toBe("mission");
    expect(parsePersonalDetailStyle("<x>")).toBe("site");
    expect(parsePrefs('{"detailStyle":"glass"}').detailStyle).toBe("glass");
    expect(parsePrefs('{"detailStyle":"fancy"}').detailStyle).toBe("site");
  });
});

describe("review countdown", () => {
  it("counts whole calendar days", () => {
    expect(reviewCountdown("2026-11-18", today)).toBe("in 12 days");
    expect(reviewCountdown("2026-11-07", today)).toBe("in 1 day");
    expect(reviewCountdown("2026-11-06", today)).toBe("due today");
    expect(reviewCountdown("2026-11-01", today)).toBe("overdue by 5 days");
    expect(reviewCountdown("2026-11-05T10:00", today)).toBe("overdue by 1 day");
  });
  it("crosses month and year boundaries", () => {
    expect(daysUntilReview("2027-01-01", new Date(2026, 11, 31))).toBe(1);
    expect(daysUntilReview("2026-03-01", new Date(2026, 1, 28))).toBe(1);
  });
  it("returns null for missing or invalid dates", () => {
    expect(reviewCountdown("", today)).toBeNull();
    expect(reviewCountdown("2026-02-30", today)).toBeNull();
    expect(reviewCountdown("soon", today)).toBeNull();
  });
});

describe("detail actions", () => {
  const base = {
    signedIn: true,
    requestsAllowed: true,
    frozen: false,
    canEdit: true,
    canMove: true,
  };
  it("full access shows every action", () => {
    expect(detailActions(base)).toEqual({
      openPage: true,
      requestChange: true,
      edit: true,
      move: true,
      askAssistant: true,
    });
  });
  it("guests only open the page", () => {
    expect(detailActions({ ...base, signedIn: false, canEdit: false, canMove: false })).toEqual({
      openPage: true,
      requestChange: false,
      edit: false,
      move: false,
      askAssistant: false,
    });
  });
  it("requests feature off hides the request action", () => {
    expect(detailActions({ ...base, requestsAllowed: false }).requestChange).toBe(false);
  });
  it("edit and move follow their own permission", () => {
    expect(detailActions({ ...base, canEdit: false })).toMatchObject({ edit: false, move: true });
    expect(detailActions({ ...base, canMove: false })).toMatchObject({ edit: true, move: false });
  });
  it("frozen snapshots never edit or move", () => {
    expect(detailActions({ ...base, frozen: true })).toMatchObject({
      edit: false,
      move: false,
      askAssistant: false,
    });
  });
  it("frozen snapshots hide AI, used-by and assessments", () => {
    expect(insightVisibility({ frozen: true, reviews: true, dependencies: true })).toEqual({
      ai: false,
      usedBy: false,
      assessments: false,
    });
    expect(insightVisibility({ frozen: false, reviews: false, dependencies: false }).usedBy).toBe(
      false,
    );
    expect(insightVisibility({ frozen: false, reviews: false, dependencies: true }).usedBy).toBe(
      true,
    );
  });
});

describe("radar quadrant label fitting", () => {
  it("shortens long labels with an ellipsis to fit the edge", () => {
    const room = labelRoom(178, "start");
    const out = fitLabel("Platforms & Infrastructure Engineering", room, 6.7);
    expect(out.endsWith("…")).toBe(true);
    expect(out.length * 6.7).toBeLessThanOrEqual(room);
    expect(fitLabel("Tools", room, 6.7)).toBe("Tools");
  });
});

it("long section names wrap onto two lines instead of being cut", async () => {
  const { wrapLabel } = await import("@/components/radar/styles/geometry");
  expect(wrapLabel("Tools", 120, 6.2)).toEqual(["Tools"]);
  expect(wrapLabel("Languages & Frameworks", 90, 6.2)).toEqual(["Languages &", "Frameworks"]);
  const one = wrapLabel("Supercalifragilisticexpialidocious", 60, 6.2);
  expect(one).toHaveLength(1);
  expect(one[0]!.endsWith("…")).toBe(true);
});
