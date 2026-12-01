import { describe, expect, test } from "bun:test";
import {
  BUILTIN_BLOCKS,
  EDITABLE_HOME_SCREENS,
  HOME_SCREENS,
  contrastRatio,
  defaultHomeLayout,
  effectiveHomeLayout,
  homeLayoutSchema,
  moveHomeBlock,
  publicHomePayload,
  sanitizeHomeLayout,
  HOME_FONTS,
  homeScreenFonts,
  homeFontStylesheets,
} from "./home-layout";
describe("home layout security and defaults", () => {
  test("only fonts used by visible blocks on the active screen load", () => {
    const d = defaultHomeLayout();
    d.screens.entry.global.bodyFont = "Sora";
    d.screens.welcome.global.bodyFont = "Orbitron";
    const block = d.screens.entry.blocks[0];
    if (!block) throw new Error("fixture");
    block.style.font = "Nunito";
    block.visible = false;
    expect(homeScreenFonts(d, "entry")).toEqual(["Sora"]);
    block.visible = true;
    block.removed = true;
    expect(homeScreenFonts(d, "entry")).toEqual(["Sora"]);
    block.removed = false;
    expect(homeScreenFonts(d, "entry")).toEqual(["Nunito", "Sora"]);
    const sheets = homeFontStylesheets(["Sora", "Nunito"]);
    expect(sheets).toHaveLength(2);
    expect(sheets[0]).toMatch(/^\/fonts\/v\/sora\.[0-9a-f]{8}\.css$/);
    expect(sheets[1]).toMatch(/^\/fonts\/v\/nunito\.[0-9a-f]{8}\.css$/);
  });
  test("allowlist contains only verified portable fonts or theme inheritance", () => {
    expect(HOME_FONTS).not.toContain("Georgia");
    expect(HOME_FONTS).not.toContain("Segoe UI");
    for (const font of HOME_FONTS) {
      const d = defaultHomeLayout();
      d.screens.entry.global.bodyFont = font;
      expect(sanitizeHomeLayout(d).screens.entry.global.bodyFont).toBe(font);
    }
  });
  test("default contains every current element on all three screens", () => {
    const d = defaultHomeLayout();
    for (const s of HOME_SCREENS)
      expect(d.screens[s].blocks.map((b) => b.id)).toEqual([...BUILTIN_BLOCKS[s]]);
    expect(sanitizeHomeLayout(d)).toEqual(d);
  });
  test("the approved default retains the timeline block but hides it", () => {
    const block = defaultHomeLayout().screens.radar.blocks.find((b) => b.id === "radar-timeline");
    expect(block?.visible).toBe(false);
    expect(block?.removed).toBe(false);
  });
  for (const [label, mutate] of [
    ["unknown type", (b: Record<string, unknown>) => (b.type = "script")],
    [
      "bad colour",
      (b: Record<string, unknown>) =>
        (b.style = { color: { mode: "custom", light: "red", dark: "#000000" } }),
    ],
    ["non-https link", (b: Record<string, unknown>) => (b.props = { href: "javascript:alert(1)" })],
    ["raw HTML", (b: Record<string, unknown>) => (b.props = { text: "<img onerror=alert(1)>" })],
    ["oversize text", (b: Record<string, unknown>) => (b.props = { text: "a".repeat(4001) })],
    [
      "arbitrary font",
      (b: Record<string, unknown>) => (b.style = { font: "https://evil.test/font" }),
    ],
    ["raw CSS", (b: Record<string, unknown>) => (b.style = { position: "fixed" })],
    [
      "unlisted internal page",
      (b: Record<string, unknown>) => (b.props = { href: "/auth?redirect=evil" }),
    ],
  ] as const)
    test(`rejects ${label}`, () => {
      const d = defaultHomeLayout();
      const b = d.screens.entry.blocks[0];
      if (!b) throw new Error("fixture");
      mutate(b as unknown as Record<string, unknown>);
      expect(() => sanitizeHomeLayout(d)).toThrow();
    });
  test("caps each screen at 60 blocks", () => {
    const d = defaultHomeLayout();
    const b = d.screens.entry.blocks[0];
    if (!b) throw new Error("fixture");
    d.screens.entry.blocks = Array.from({ length: 61 }, (_, i) => ({ ...b, id: `b-${i}` }));
    expect(() => sanitizeHomeLayout(d)).toThrow();
  });
  test("built-ins cannot disappear from tray or be spoofed", () => {
    const d = defaultHomeLayout();
    d.screens.entry.blocks.shift();
    expect(() => sanitizeHomeLayout(d)).toThrow();
  });
  test("missing and unreadable configuration falls back to original", () => {
    for (const config of [
      null,
      undefined,
      { published: { schema: 999 } },
      { draft: defaultHomeLayout() },
    ])
      expect(effectiveHomeLayout(config)).toEqual(defaultHomeLayout());
  });
  test("public payload contains published only, never drafts or history", () => {
    const d = defaultHomeLayout();
    expect(
      publicHomePayload({
        published: d,
        draft: { secret: "draft" },
        history: [{ actor: "private" }],
      }),
    ).toEqual(d);
    expect(publicHomePayload({ draft: d, history: [] })).toBeNull();
  });
  test("removed built-ins retained and reorder preserves behaviour identity", () => {
    const d = defaultHomeLayout();
    const b = d.screens.entry.blocks[0];
    if (!b) throw new Error("fixture");
    b.removed = true;
    expect(sanitizeHomeLayout(d).screens.entry.blocks[0]?.removed).toBe(true);
    expect(moveHomeBlock(d, "entry", "entry-signin", 0).screens.entry.blocks[0]?.id).toBe(
      "entry-signin",
    );
  });
  test("WCAG warning threshold can detect low contrast", () => {
    expect(contrastRatio("#ffffff", "#ffffff")).toBe(1);
    expect(contrastRatio("#000000", "#ffffff")).toBe(21);
  });
  test("retired welcome screen stays in stored data but is no longer editable", () => {
    expect(EDITABLE_HOME_SCREENS).toEqual(["entry", "radar"]);
    const d = defaultHomeLayout();
    // The live database validator (home_layout_valid) requires entry+welcome+radar, so the
    // data model keeps a welcome screen even though nothing renders it any more.
    expect(sanitizeHomeLayout(d).screens.welcome.blocks.map((b) => b.id)).toContain(
      "welcome-explore",
    );
    const missing = structuredClone(d) as { screens: Record<string, unknown> };
    delete missing.screens.welcome;
    expect(homeLayoutSchema.safeParse(missing).success).toBe(false);
  });
});
