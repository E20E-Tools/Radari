import { describe, expect, test } from "bun:test";
import {
  LEGACY_SECTIONS,
  LEGACY_TABS,
  MANAGE_GROUPS,
  SETTING_INDEX,
  searchSettings,
  settingPath,
  MANAGE_SECTIONS,
  filterSections,
  resolveSection,
  resolveTab,
  resolveTarget,
  showsNotificationsEntry,
  visibleSections,
  type ManageAccess,
} from "./manage-sections";

const all = () => true;
const admin: ManageAccess = { signedIn: true, isAdmin: true, canEdit: true, allowed: all };
const editor: ManageAccess = { signedIn: true, isAdmin: false, canEdit: true, allowed: all };
const viewer: ManageAccess = { signedIn: true, isAdmin: false, canEdit: false, allowed: all };
const ids = (a: ManageAccess) => visibleSections(a).map((s) => s.id);
const tabsOf = (a: ManageAccess, id: string) =>
  visibleSections(a)
    .find((s) => s.id === id)
    ?.tabs?.map((t) => t.id);
/** Section + tab an old /manage link opens for this person. */
const opens = (raw: string, a: ManageAccess, rawTab?: string) => {
  const target = resolveTarget(raw, rawTab);
  if (!target || "href" in target) return target;
  const section = resolveSection(target.section, a);
  return section ? { section: section.id, tab: resolveTab(section, target.tab) } : null;
};

describe("Settings structure", () => {
  test("six task groups in order; every section belongs to one", () => {
    expect(MANAGE_GROUPS.map((g) => g.id)).toEqual([
      "content",
      "site",
      "people",
      "workflow",
      "services",
      "platform",
    ]);
    const groups = new Set(MANAGE_GROUPS.map((g) => g.id));
    for (const s of MANAGE_SECTIONS) expect(groups.has(s.group)).toBe(true);
  });

  test("an admin sees twelve sections; My notifications shows only while its page is off", () => {
    expect(ids(admin)).toEqual([
      "site-look",
      "technologies",
      "structure",
      "import",
      "users",
      "sign-in",
      "requests-review",
      "ai",
      "integrations",
      "notifications",
      "health",
      "activity",
    ]);
    expect(ids({ ...admin, allowed: (k) => k !== "follows" })).toContain("preferences");
  });

  test("each section id appears once (no duplicate settings homes)", () => {
    const list = MANAGE_SECTIONS.map((s) => s.id);
    expect(new Set(list).size).toBe(list.length);
  });

  test("merged sections keep every former section as a tab", () => {
    expect(tabsOf(admin, "site-look")).toEqual(["identity", "look", "home", "menu"]);
    expect(tabsOf(admin, "users")).toEqual(["accounts", "teams", "groups", "matrix", "rules"]);
    expect(tabsOf(admin, "requests-review")).toEqual(["requests", "committee", "compliance"]);
    expect(tabsOf(admin, "ai")).toEqual(["provider", "tools"]);
    expect(tabsOf(admin, "notifications")).toEqual(["email", "channels"]);
    expect(tabsOf(admin, "health")).toEqual([
      "status",
      "monitoring",
      "features",
      "architecture",
      "code-map",
    ]);
    expect(tabsOf(admin, "activity")).toEqual([
      "log",
      "reports",
      "permissions",
      "searches",
      "feedback",
    ]);
    expect(tabsOf(admin, "integrations")).toEqual(["dev", "directory", "api", "refs"]);
  });
});

describe("Old links open the new place", () => {
  test("every old id and moved tab points at an existing section and tab", () => {
    for (const [oldId, target] of [
      ...Object.entries(LEGACY_SECTIONS),
      ...Object.entries(LEGACY_TABS),
    ]) {
      if ("href" in target) continue;
      const s = MANAGE_SECTIONS.find((x) => x.id === target.section);
      expect(s, oldId).toBeDefined();
      if (target.tab)
        expect(
          s?.tabs?.some((t) => t.id === target.tab),
          oldId,
        ).toBe(true);
    }
  });

  test("old ids map to the agreed sections and tabs", () => {
    expect(opens("items", admin)).toEqual({ section: "technologies", tab: "list" });
    expect(opens("publishing", admin)).toEqual({ section: "import", tab: undefined });
    expect(opens("branding", admin)).toEqual({ section: "site-look", tab: "identity" });
    expect(opens("about", admin)).toEqual({ section: "site-look", tab: "identity" });
    expect(opens("appearance", admin)).toEqual({ section: "site-look", tab: "look" });
    expect(opens("settings", admin)).toEqual({ section: "site-look", tab: "look" });
    expect(opens("home-page", admin)).toEqual({ section: "site-look", tab: "home" });
    expect(opens("navigation", admin)).toEqual({ section: "site-look", tab: "menu" });
    expect(opens("people", admin)).toEqual({ section: "users", tab: "accounts" });
    expect(opens("teams", admin)).toEqual({ section: "users", tab: "teams" });
    expect(opens("governance", admin)).toEqual({ section: "requests-review", tab: "compliance" });
    expect(opens("committee", admin)).toEqual({ section: "requests-review", tab: "committee" });
    expect(opens("permissions", admin)).toEqual({ section: "users", tab: "groups" });
    expect(opens("ai-tools", admin)).toEqual({ section: "ai", tab: "tools" });
    expect(opens("email", admin)).toEqual({ section: "notifications", tab: "email" });
    expect(opens("security", admin)).toEqual({ section: "health", tab: "monitoring" });
    expect(opens("system-status", admin)).toEqual({ section: "health", tab: "status" });
    expect(opens("features", admin)).toEqual({ section: "health", tab: "features" });
    expect(opens("change-log", admin)).toEqual({ section: "activity", tab: "log" });
    expect(opens("reports", admin)).toEqual({ section: "activity", tab: "reports" });
    expect(opens("insights", admin)).toEqual({ section: "activity", tab: "searches" });
  });

  test("tabs that moved to another section follow it", () => {
    expect(opens("integrations", admin, "notify")).toEqual({
      section: "notifications",
      tab: "channels",
    });
    expect(opens("permissions", admin, "audit")).toEqual({
      section: "activity",
      tab: "permissions",
    });
    expect(opens("permissions", admin, "matrix")).toEqual({ section: "users", tab: "matrix" });
    expect(opens("permissions", admin, "rules")).toEqual({ section: "users", tab: "rules" });
    expect(opens("committee", admin, "compliance")).toEqual({
      section: "requests-review",
      tab: "compliance",
    });
    expect(opens("permissions", editor, "rules")).toBeNull();
    expect(opens("committee", editor, "compliance")).toBeNull();
    expect(opens("insights", admin, "feedback")).toEqual({ section: "activity", tab: "feedback" });
    expect(opens("integrations", admin, "dev")).toEqual({ section: "integrations", tab: "dev" });
  });

  test("no section, or the old Overview, opens the Settings landing page", () => {
    for (const who of [admin, editor, viewer]) {
      expect(resolveSection(undefined, who)).toBeNull();
      expect(resolveSection("overview", who)).toBeNull();
    }
  });

  test("a section the user cannot open falls back to the landing page", () => {
    expect(resolveSection("health", editor)).toBeNull();
    expect(resolveSection("features", editor)).toBeNull();
    expect(resolveSection("users", viewer)).toBeNull();
    expect(resolveSection("people", viewer)).toBeNull();
    expect(resolveSection("branding", editor)).toBeNull();
  });

  test("sub-tabs fall back to the first visible tab", () => {
    const integrations = resolveSection("integrations", admin);
    expect(resolveTab(integrations, "api")).toBe("api");
    expect(resolveTab(integrations, "nope")).toBe("dev");
    expect(resolveTab(resolveSection("structure", admin), "x")).toBeUndefined();
  });
});

describe("Settings role visibility", () => {
  test("the home page builder is admin only, including direct links", () => {
    expect(opens("home-page", admin)).toEqual({ section: "site-look", tab: "home" });
    expect(ids(editor)).not.toContain("site-look");
    expect(ids(viewer)).not.toContain("site-look");
    expect(opens("home-page", viewer)).toBeNull();
  });

  test("editors see Technologies and Import (with Excel import) only", () => {
    expect(ids(editor)).toEqual(["technologies", "import"]);
    const noExcel = { ...editor, allowed: (k: string) => k !== "excel_import" };
    expect(ids(noExcel)).toEqual(["technologies"]);
  });

  test("viewers have nothing in Settings while the Notifications page is on", () => {
    expect(ids(viewer)).toEqual([]);
    expect(ids({ ...viewer, allowed: (k) => k !== "follows" })).toEqual(["preferences"]);
    expect(ids({ ...viewer, signedIn: false })).toEqual([]);
  });

  test("feature switches hide tabs, and a section with no tabs left disappears", () => {
    const off = new Set([
      "ai",
      "ai_insights",
      "integrations_center",
      "reports_activity",
      "team_usage",
      "governance_center",
      "governance_committee",
      "requests",
    ]);
    const who = { ...admin, allowed: (k: string) => !off.has(k) };
    const list = ids(who);
    for (const id of ["ai", "integrations", "committee", "requests-review"])
      expect(list).not.toContain(id);
    expect(tabsOf(who, "users")).toEqual(["accounts", "groups", "matrix", "rules"]);
    expect(tabsOf(who, "notifications")).toEqual(["email"]);
    expect(tabsOf(who, "activity")).not.toContain("reports");
    expect(tabsOf(who, "health")).toContain("features");
  });

  test("each governance tab is available independently of the other two", () => {
    const committeeOnly = { ...admin, allowed: (key: string) => key === "governance_committee" };
    expect(tabsOf(committeeOnly, "requests-review")).toEqual(["committee"]);
    expect(opens("requests-review", committeeOnly)).toEqual({
      section: "requests-review",
      tab: "committee",
    });
  });
});

describe("Settings search", () => {
  const list = visibleSections(admin);
  const found = (q: string) => filterSections(list, q).map((s) => s.id);

  test("look words find the one Site look section", () => {
    expect(found("logo")).toEqual(["site-look"]);
    expect(found("font")).toEqual(["site-look"]);
    expect(found("signature theme")).toEqual(["site-look"]);
    expect(found("palette")).toEqual(["site-look"]);
  });

  test("editors and viewers are not pointed at admin-only look settings", () => {
    for (const who of [editor, viewer]) {
      const mine = (q: string) => filterSections(visibleSections(who), q).map((s) => s.id);
      for (const q of ["logo", "palette", "font", "footer", "signature theme", "dark"])
        expect(mine(q)).toEqual([]);
      expect(searchSettings(visibleSections(who), "dark mode")).toEqual([]);
    }
  });

  test("only one section holds the look settings (no duplicate look sections)", () => {
    expect(MANAGE_SECTIONS.filter((s) => s.keywords.includes("font")).map((s) => s.id)).toEqual([
      "site-look",
    ]);
  });

  test("words find the merged homes", () => {
    expect(found("mfa")).toContain("sign-in");
    expect(found("WEBHOOKS")).toContain("notifications");
    expect(found("switches")).toEqual(["health"]);
    expect(found("unmet")).toEqual(["activity"]);
    expect(found("briefing")).toEqual(["ai"]);
    expect(found("zzz-nothing")).toEqual([]);
  });

  test("tab titles are searchable", () => {
    expect(found("permission changes")).toContain("activity");
  });

  test("empty query returns every visible section", () => {
    expect(found("  ")).toHaveLength(list.length);
  });
});

describe("Setting search", () => {
  test("every indexed setting points at a real section and, where it has tabs, a valid tab", () => {
    for (const e of SETTING_INDEX) {
      const s = MANAGE_SECTIONS.find((x) => x.id === e.section);
      expect(s, e.label).toBeDefined();
      if (s?.tabs)
        expect(
          s.tabs.some((t) => t.id === e.tab),
          e.label,
        ).toBe(true);
    }
  });

  test("setting search jumps to the right place and respects role", () => {
    expect(searchSettings(visibleSections(admin), "daily limit")[0]).toMatchObject({
      section: "ai",
      tab: "provider",
    });
    expect(searchSettings(visibleSections(admin), "logo")[0]).toMatchObject({
      section: "site-look",
      tab: "identity",
    });
    expect(searchSettings(visibleSections(viewer), "logo")).toEqual([]);
    expect(searchSettings(visibleSections(viewer), "settings style")).toEqual([]);
    expect(searchSettings(visibleSections(admin), "git sync")).toMatchObject([
      { section: "integrations", tab: "api", anchor: "git-sync-mode" },
    ]);
  });

  test("search results name the tab and skip tabs a person cannot open", () => {
    const list = visibleSections(admin);
    expect(settingPath(list, { section: "site-look", tab: "menu" })).toBe("Site look › Top menu");
    expect(settingPath(list, { section: "technologies" })).toBe(
      list.find((s) => s.id === "technologies")!.title,
    );
    const teams = SETTING_INDEX.filter((e) => e.tab === "teams");
    expect(teams.length).toBeGreaterThan(0);
    const noTeams: ManageAccess = { ...admin, allowed: (k) => k !== "team_usage" };
    const hits = (who: ManageAccess) =>
      teams
        .flatMap((e) => searchSettings(visibleSections(who), e.label))
        .filter((e) => e.tab === "teams");
    expect(hits(admin).length).toBeGreaterThan(0);
    expect(hits(noTeams)).toEqual([]);
  });

  test("page layout choices are findable by what they show", () => {
    for (const q of ["heatmap", "review queue", "member cards"])
      expect(searchSettings(visibleSections(admin), q)[0]).toMatchObject({
        section: "site-look",
        tab: "look",
        anchor: "look-pages",
      });
  });
});

describe("account menu Notifications entry", () => {
  const only =
    (...on: string[]) =>
    (k: string) =>
      on.includes(k);
  test("shows whenever My notifications has something to open", () => {
    expect(showsNotificationsEntry(true, only("follows"))).toBe(true);
    expect(showsNotificationsEntry(true, only("weekly_digest"))).toBe(true);
    // Request emails alone (digest off) once had no menu entry (review, 3 Dec 2026).
    expect(showsNotificationsEntry(true, only("requests"))).toBe(true);
  });
  test("hidden for guests and when nothing can be set", () => {
    expect(showsNotificationsEntry(false, all)).toBe(false);
    expect(showsNotificationsEntry(true, only("ai", "team_usage"))).toBe(false);
  });
  test("matches the My notifications section when the Notifications page is off", () => {
    for (const on of [["weekly_digest"], ["requests"], ["ai"]]) {
      const allowed = only(...on);
      const section = resolveSection("preferences", { ...editor, isAdmin: false, allowed });
      expect(showsNotificationsEntry(true, allowed)).toBe(section !== null);
    }
  });
});
