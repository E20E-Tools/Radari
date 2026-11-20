import { describe, expect, it } from "vitest";
import { itemUsedByTeam, teamOptions, teamSlug } from "./team-filter";
import type { RadarItem } from "./radar-types";

const it_ = (id: string, teamsUsing?: string) => ({ id, teamsUsing }) as RadarItem;

describe("team filter", () => {
  it("builds options from teamsUsing, skipping placeholders and duplicates", () => {
    const opts = teamOptions([
      it_("a", "Platform Team, Data Team"),
      it_("b", "platform team"),
      it_("c", "To be confirmed (placeholder)"),
    ]);
    expect(opts.map((o) => o.slug)).toEqual(["data-team", "platform-team"]);
    expect(opts.find((o) => o.slug === "platform-team")?.count).toBe(2);
  });
  it("matches an item by slug", () => {
    expect(teamSlug("Platform Team")).toBe("platform-team");
    expect(itemUsedByTeam(it_("a", "Frontend، Platform Team"), "platform-team")).toBe(true);
    expect(itemUsedByTeam(it_("b", "Data Team"), "platform-team")).toBe(false);
  });
});
