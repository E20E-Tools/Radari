import { describe, expect, test } from "bun:test";
import {
  LEGACY_SECTIONS,
  MANAGE_GROUPS,
  SETTING_INDEX,
  searchSettings,
  MANAGE_SECTIONS,
  filterSections,
  resolveSection,
  resolveTab,
  visibleSections,
  type ManageAccess,
} from "./manage-sections";

const all = () => true;
const admin: ManageAccess = { signedIn: true, isAdmin: true, canEdit: true, allowed: all };
const editor: ManageAccess = { signedIn: true, isAdmin: false, canEdit: true, allowed: all };
const viewer: ManageAccess = { signedIn: true, isAdmin: false, canEdit: false, allowed: all };
const ids = (a: ManageAccess) => visibleSections(a).map((s) => s.id);

describe("Settings section resolution", () => {
  test("every old tab id maps to an existing new section", () => {
    for (const [oldId, newId] of Object.entries(LEGACY_SECTIONS)) {
      expect(MANAGE_SECTIONS.some((s) => s.id === newId)).toBe(true);
      expect(resolveSection(oldId, admin)?.id).toBe(newId);
    }
  });

  test("old ids map to the agreed sections", () => {
    expect(resolveSection("items", admin)?.id).toBe("technologies");
    expect(resolveSection("publishing", admin)?.id).toBe("import");
    expect(resolveSection("settings", admin)?.id).toBe("appearance");
    expect(resolveSection("branding", admin)?.id).toBe("branding");
    expect(resolveSection("about", admin)?.id).toBe("branding");
    expect(resolveSection("security", admin)?.id).toBe("monitoring");
    expect(resolveSection("radar-design", admin)?.id).toBe("appearance");
    expect(resolveSection("people", admin)?.id).toBe("users");
    expect(resolveSection("oversight", admin)?.id).toBe("monitoring");
    expect(resolveSection("integrations", admin)?.id).toBe("integrations");
    expect(resolveSection("governance", admin)?.id).toBe("governance");
    expect(resolveSection("reports", admin)?.id).toBe("reports");
    expect(resolveSection("ai", admin)?.id).toBe("ai");
  });

  test("no section, or the old Overview, opens the Settings landing page", () => {
    for (const who of [admin, editor, viewer]) {
      expect(resolveSection(undefined, who)).toBeNull();
      expect(resolveSection("overview", who)).toBeNull();
    }
  });

  test("a section the user cannot open falls back to the landing page", () => {
    expect(resolveSection("features", editor)).toBeNull();
    expect(resolveSection("users", viewer)).toBeNull();
    expect(resolveSection("people", viewer)).toBeNull();
    expect(resolveSection("branding", editor)).toBeNull();
  });

  test("sub-tabs fall back to the first tab", () => {
    const integrations = resolveSection("integrations", admin);
    expect(resolveTab(integrations, "dev")).toBe("dev");
    expect(resolveTab(integrations, "nope")).toBe("notify");
    expect(resolveTab(resolveSection("ai", admin), "usage")).toBeUndefined();
    expect(resolveTab(resolveSection("appearance", admin), "x")).toBeUndefined();
  });
});

describe("Settings role visibility", () => {
  test("Home Page Builder is admin only including direct section URLs", () => {
    expect(resolveSection("home-page", admin)?.id).toBe("home-page");
    expect(ids(editor)).not.toContain("home-page");
    expect(ids(viewer)).not.toContain("home-page");
    expect(resolveSection("home-page", viewer)).toBeNull();
  });
  test("admin sees every section", () => {
    expect(ids(admin)).toEqual(MANAGE_SECTIONS.map((s) => s.id));
  });

  test("editor sees Technologies, Import (with Excel import) and Notifications only", () => {
    expect(ids(editor)).toEqual(["technologies", "import", "preferences"]);
  });

  test("editor without Excel import does not see Import", () => {
    const noExcel = { ...editor, allowed: (k: string) => k !== "excel_import" };
    expect(ids(noExcel)).toEqual(["technologies", "preferences"]);
  });

  test("viewer sees only Notifications (Appearance is admin-only); signed-out sees nothing", () => {
    expect(ids(viewer)).toEqual(["preferences"]);
    expect(resolveSection("appearance", viewer)).toBeNull();
    expect(ids({ ...viewer, allowed: (k) => k !== "weekly_digest" })).toEqual([]);
    expect(ids({ ...viewer, signedIn: false })).toEqual([]);
  });

  test("feature switches hide their admin sections", () => {
    const off = new Set([
      "ai",
      "integrations_center",
      "reports_activity",
      "team_usage",
      "governance_center",
      "governance_committee",
      "requests",
    ]);
    const list = ids({ ...admin, allowed: (k) => !off.has(k) });
    for (const id of [
      "ai",
      "integrations",
      "reports",
      "teams",
      "governance",
      "committee",
      "requests-review",
    ])
      expect(list).not.toContain(id);
    expect(list).toContain("features");
  });
});

describe("Settings search", () => {
  const list = visibleSections(admin);
  const found = (q: string) => filterSections(list, q).map((s) => s.id);

  test("logo finds Branding; font, theme and colour find the one Appearance section", () => {
    expect(found("logo")).toEqual(["branding"]);
    expect(found("font")).toEqual(["appearance"]);
    expect(found("signature theme")).toEqual(["appearance"]);
    expect(found("palette")).toEqual(["appearance"]);
  });

  test("editors and viewers are not pointed at admin-only look settings", () => {
    for (const who of [editor, viewer]) {
      const mine = (q: string) => filterSections(visibleSections(who), q).map((s) => s.id);
      expect(mine("logo")).toEqual([]);
      expect(mine("palette")).toEqual([]);
      expect(mine("font")).toEqual([]);
      expect(mine("footer")).toEqual([]);
      expect(mine("signature theme")).toEqual([]);
      expect(mine("dark")).toEqual([]);
      expect(searchSettings(visibleSections(who), "dark mode")).toEqual([]);
    }
  });

  test("only one Appearance section exists (no duplicate look sections)", () => {
    expect(MANAGE_SECTIONS.filter((s) => s.keywords.includes("font")).map((s) => s.id)).toEqual([
      "appearance",
    ]);
  });

  test("mfa finds Sign-in & security", () => {
    expect(found("mfa")).toContain("sign-in");
  });

  test("matching is case-insensitive and needs every word", () => {
    expect(found("WEBHOOKS")).toContain("integrations");
    expect(found("menu links")).toEqual(["navigation"]);
    expect(found("zzz-nothing")).toEqual([]);
  });

  test("empty query returns every visible section", () => {
    expect(found("  ")).toHaveLength(list.length);
  });
});

describe("Settings groups and setting search", () => {
  test("six groups in the agreed order; every section belongs to one", () => {
    expect(MANAGE_GROUPS.map((g) => g.id)).toEqual([
      "site",
      "content",
      "people",
      "workflow",
      "ai",
      "system",
    ]);
    const groups = new Set(MANAGE_GROUPS.map((g) => g.id));
    for (const s of MANAGE_SECTIONS) expect(groups.has(s.group)).toBe(true);
  });

  test("each section id appears once (no duplicate settings homes)", () => {
    const ids = MANAGE_SECTIONS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("every indexed setting points at a real section and valid tab", () => {
    for (const e of SETTING_INDEX) {
      const s = MANAGE_SECTIONS.find((x) => x.id === e.section);
      expect(s).toBeDefined();
      if (e.tab) expect(s?.tabs?.some((t) => t.id === e.tab)).toBe(true);
    }
  });

  test("setting search jumps to the right place and respects role", () => {
    expect(searchSettings(visibleSections(admin), "daily limit")[0]).toMatchObject({
      section: "ai",
    });
    expect(searchSettings(visibleSections(admin), "logo")[0]?.section).toBe("branding");
    expect(searchSettings(visibleSections(viewer), "logo")).toEqual([]);
    expect(searchSettings(visibleSections(viewer), "settings style")).toEqual([]);
  });

  test("page layout choices are findable by what they show", () => {
    for (const q of ["heatmap", "review queue", "member cards"])
      expect(searchSettings(visibleSections(admin), q)[0]).toMatchObject({
        section: "appearance",
        anchor: "look-pages",
      });
  });
});
