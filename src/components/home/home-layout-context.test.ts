import { expect, test } from "bun:test";
import { blockStyle } from "./home-layout-context";
import { CUSTOM_BLOCKS, defaultHomeLayout, type HomeBlock } from "@/lib/home-layout";

function styled(type: HomeBlock["type"], id: string): HomeBlock {
  const base = defaultHomeLayout().screens.entry.blocks[0];
  if (!base) throw new Error("missing fixture");
  return {
    ...base,
    type,
    id,
    style: {
      background: { mode: "custom", light: "#123456", dark: "#654321" },
      color: { mode: "custom", light: "#ffffff", dark: "#eeeeee" },
    },
  };
}
for (const id of ["welcome-sections", "welcome-latest", "radar-filters", "radar-list"])
  test(`${id} preserves theme button and background tokens`, () => {
    const css = blockStyle(styled("builtin", id), false) as Record<string, unknown>;
    expect(css["--card"]).toBe("#123456");
    expect(css["--foreground"]).toBe("#ffffff");
    expect(css["--primary"]).toBeUndefined();
    expect(css["--primary-foreground"]).toBeUndefined();
    expect(css["--background"]).toBeUndefined();
  });
for (const type of ["card", "callout"] as const)
  test(`${type} preserves theme primary tokens in dark mode`, () => {
    const css = blockStyle(styled(type, "custom"), true) as Record<string, unknown>;
    expect(css["--card"]).toBe("#654321");
    expect(css["--primary"]).toBeUndefined();
    expect(css["--primary-foreground"]).toBeUndefined();
    expect(css["--background"]).toBeUndefined();
  });
for (const id of ["entry-signin", "entry-guest", "welcome-explore", "custom"])
  test(`${id} maps button colours to primary tokens`, () => {
    const css = blockStyle(styled(id === "custom" ? "button" : "builtin", id), false) as Record<
      string,
      unknown
    >;
    expect(css["--primary"]).toBe("#123456");
    expect(css["--primary-foreground"]).toBe("#ffffff");
    expect(css["--background"]).toBeUndefined();
  });
for (const type of CUSTOM_BLOCKS)
  test(`${type} carries the complete bounded root style contract`, () => {
    const block = styled(type, "custom");
    block.style = {
      ...block.style,
      font: "Nunito",
      fontSize: 24,
      fontWeight: "600",
      borderColor: { mode: "custom", light: "#abcdef", dark: "#fedcba" },
      borderWidth: 2,
      padding: 8,
      margin: 4,
      radius: 6,
      shadow: "small",
      width: 300,
      height: 80,
      textAlign: "center",
    };
    const css = blockStyle(block, false) as Record<string, unknown>;
    expect(css.backgroundColor).toBe("#123456");
    expect(css.color).toBe("#ffffff");
    expect(css.fontFamily).toBe('"Nunito"');
    expect(css["--font-sans"]).toBe('"Nunito"');
    expect(css["--card"]).toBe("#123456");
    expect(css.borderWidth).toBe(2);
    expect(css.borderColor).toBe("#abcdef");
    expect(css.padding).toBe(8);
    expect(css.margin).toBe(4);
    expect(css.borderRadius).toBe(6);
    expect(css.boxShadow).toBe("var(--home-shadow-small)");
    expect(css.fontSize).toBe(24);
    expect(css.fontWeight).toBe("600");
    expect(css.width).toBe("min(100%, 300px)");
    expect(css.minHeight).toBe(80);
    expect(css.textAlign).toBe("center");
  });
