import { describe, expect, it } from "vitest";
import {
  DEFAULT_MENU,
  MENU_LIMITS,
  relocateMenuEntry,
  roleOf,
  validateMenu,
  visibleMenu,
  type MenuEntry,
} from "./nav-menu";

const link = (o: Partial<MenuEntry>): MenuEntry => ({
  id: "x",
  kind: "page",
  to: "/history",
  labelEn: "History",
  labelAr: "السجل",
  roles: ["admin"],
  ...o,
});

describe("top menu", () => {
  it("a group's display audience also restricts its children", () => {
    const menu = [
      link({ kind: "group", children: [link({ id: "child", roles: ["viewer", "admin"] })] }),
    ];
    expect(visibleMenu(menu, "viewer")).toEqual([]);
    expect(visibleMenu(menu, "admin")[0]?.children).toHaveLength(1);
  });
  it("moves a link between groups and top level with identity and display roles preserved", () => {
    const item = link({ id: "item" });
    const other = link({ id: "other", to: "/compare" });
    const menu = [
      link({ id: "a", kind: "group", children: [item] }),
      link({ id: "b", kind: "group", children: [other] }),
    ];
    const moved = relocateMenuEntry(menu, "item", "b");
    expect(moved.map((e) => e.id)).toEqual(["b"]);
    expect(moved[0]?.children).toEqual([other, item]);
    expect(relocateMenuEntry(moved, "item", null)).toEqual([
      link({ id: "b", kind: "group", children: [other] }),
      item,
    ]);
    expect(menu[0]?.children).toEqual([item]);
  });
  it("refuses missing targets and full groups", () => {
    const item = link({ id: "item" });
    const menu = [
      item,
      link({
        id: "full",
        kind: "group",
        children: Array.from({ length: MENU_LIMITS.children }, (_, i) =>
          link({ id: `child-${i}` }),
        ),
      }),
    ];
    expect(relocateMenuEntry(menu, "item", "missing")).toBe(menu);
    expect(relocateMenuEntry(menu, "item", "full")).toBe(menu);
  });
  it("disabled links remain stored and restore without granting roles", () => {
    const menu = [link({ to: "/ai-suggest" })];
    expect(
      visibleMenu(menu, "admin", false, {
        ai_analyst: { key: "ai_analyst", enabled: false, audience: "everyone" },
      }),
    ).toEqual([]);
    expect(visibleMenu(menu, "admin")).toEqual(menu);
    expect(visibleMenu(menu, "viewer")).toEqual([]);
  });
  it("duplicate identities and credential-bearing URLs cannot be saved", () => {
    expect(validateMenu([link({}), link({})])).not.toBeNull();
    expect(
      validateMenu([link({ kind: "external", url: "https://user:password@example.com" })]),
    ).not.toBeNull();
  });
  it("default menu is valid", () => expect(validateMenu(DEFAULT_MENU)).toBeNull());
  it("guests see History under Analyze, no retired What's New and no Workspace group", () => {
    const menu = visibleMenu(undefined, "guest");
    const analyze = menu.find((e) => e.id === "analyze");
    expect(analyze?.children?.map((c) => c.id)).toContain("history");
    expect(analyze?.children?.map((c) => c.id)).not.toContain("whats-new");
    expect(menu.find((e) => e.id === "workspace")).toBeUndefined();
  });
  it("signed-in roles see Governance committee under Analyze; guests do not", () => {
    for (const role of ["viewer", "editor", "admin"] as const) {
      const analyze = visibleMenu(undefined, role).find((e) => e.id === "analyze");
      expect(analyze?.children?.map((c) => c.id)).toContain("committee");
    }
    const guestAnalyze = visibleMenu(undefined, "guest").find((e) => e.id === "analyze");
    expect(guestAnalyze?.children?.map((c) => c.id)).not.toContain("committee");
  });
  it("hides entries not allowed for the role", () => {
    expect(visibleMenu([link({})], "viewer")).toHaveLength(0);
    expect(visibleMenu([link({})], "admin")).toHaveLength(1);
  });
  it("external links must use https", () => {
    expect(validateMenu([link({ kind: "external", url: "http://a.com" })])).not.toBeNull();
    expect(validateMenu([link({ kind: "external", url: "https://a.com" })])).toBeNull();
  });
  it("groups cannot be nested and need links", () => {
    expect(validateMenu([link({ kind: "group", children: [] })])).not.toBeNull();
    const nested = link({
      kind: "group",
      children: [link({ kind: "group", children: [link({})] })],
    });
    expect(validateMenu([nested])).not.toBeNull();
  });
  it("broken saved menu falls back to the default", () => {
    expect(visibleMenu([link({ labelEn: "" })], "admin")).toHaveLength(DEFAULT_MENU.length);
  });
  it("maps account to role", () => {
    expect(roleOf({ signedIn: false, isAdmin: false, canEdit: false })).toBe("guest");
    expect(roleOf({ signedIn: true, isAdmin: false, canEdit: true })).toBe("editor");
    expect(roleOf({ signedIn: true, isAdmin: true, canEdit: true })).toBe("admin");
    expect(roleOf({ signedIn: true, isAdmin: false, canEdit: false })).toBe("viewer");
  });
});

const hasBoard = (m: MenuEntry[]) => JSON.stringify(m).includes('"/board"');
describe("board review removed", () => {
  it("nobody sees it in the default menu", () => {
    expect(hasBoard(visibleMenu(undefined, "admin"))).toBe(false);
    expect(hasBoard(visibleMenu(undefined, "editor", true))).toBe(false);
  });
  it("a saved menu that still lists it keeps its other entries", () => {
    const saved = JSON.parse(JSON.stringify(DEFAULT_MENU)) as MenuEntry[];
    saved[saved.length - 1]!.children!.push({
      id: "board",
      kind: "page",
      to: "/board",
      labelEn: "Board",
      labelAr: "م",
      roles: ["admin"],
    } as MenuEntry);
    saved[0]!.labelEn = "My custom label";
    const shown = visibleMenu(saved, "admin");
    expect(hasBoard(shown)).toBe(false);
    expect(shown[0]!.labelEn).toBe("My custom label");
  });
});

describe("retired What's New page", () => {
  it("is hidden at render time without changing the stored menu", () => {
    const saved = JSON.parse(JSON.stringify(DEFAULT_MENU)) as MenuEntry[];
    saved[2]!.children!.push({
      id: "whats-new",
      kind: "page",
      to: "/whats-new",
      labelEn: "What's New",
      labelAr: "ج",
      roles: ["guest", "viewer", "editor", "admin"],
    } as MenuEntry);
    saved.push({
      id: "wn-top",
      kind: "page",
      to: "/whats-new",
      labelEn: "New",
      labelAr: "ج",
      roles: ["guest"],
    } as MenuEntry);
    const before = JSON.stringify(saved);
    const shown = visibleMenu(saved, "guest");
    expect(JSON.stringify(shown)).not.toContain("/whats-new");
    expect(shown.some((e) => e.id === "analyze")).toBe(true);
    expect(JSON.stringify(saved)).toBe(before);
  });
});
